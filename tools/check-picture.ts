import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { deltaE, labOf, rgbOf } from '../tests/picture/colour.ts';
import type { Measured } from '../tests/picture/page.ts';

/**
 * Draws the example in a browser and checks the picture against section 8 of docs/DESIGN_GUIDELINES.md: colours of the
 * floors, places of the walls, and whether any view changed since the baseline was approved. Usage:
 *   npm run check:picture              compares
 *   npm run check:picture -- --write   makes what is drawn now the baseline, after somebody looked at the pictures
 * The pictures are left in work/picture, which is not part of the repository.
 */
const BASELINE = new URL('../tests/picture/baseline.json', import.meta.url);
const OUT = new URL('../work/picture/', import.meta.url);
/** Colours of the reference picture. Finishes it does not show have no target. */
const TARGETS: Readonly<Record<string, string>> = { tile: '#d5c3a0', planks: '#c8b392', 'wide-planks': '#a08365', terrazzo: '#b3b3b3', carpet: '#adaeb0', bare: '#71675d', highlight: '#7eb0c4' };
const MAX_DELTA_E = 10;
const MAX_WALL_MM = 10;
/** Other graphics chips round a little differently. Of a whole floor, one missing chair changes its field by 2. */
const MAX_FIELD_DELTA_E = 1.5;
/** Installed browser of this machine, or Chrome as on GitHub. */
const CHROMIUM = '/opt/pw-browsers/chromium';

const say = (text: string): void => { process.stdout.write(`${text}\n`); };
const measure = async (): Promise<Measured> => {
  const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, watch: null, hmr: false } });
  const browser = await chromium.launch(existsSync(CHROMIUM) ? { executablePath: CHROMIUM } : { channel: 'chrome' });
  try {
    await server.listen();
    const page = await browser.newPage();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('The page is not served.');
    await page.goto(`http://127.0.0.1:${String(address.port)}/SpaceTwin/tests/picture/index.html`);
    await page.waitForFunction(() => window.measured !== undefined);
    return await page.evaluate(() => window.measured ?? Promise.reject(new Error('Nothing was measured.')));
  } finally {
    await browser.close();
    await server.close();
  }
};

const { floors, walls, views, pictures } = await measure();
mkdirSync(OUT, { recursive: true });
for (const [name, url] of Object.entries(pictures)) writeFileSync(new URL(`${name}.png`, OUT), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));

const problems: string[] = [];
say('Floors, difference to the reference (CIEDE2000):');
for (const [finish, colour] of Object.entries(floors)) {
  const target = TARGETS[finish];
  const delta = target === undefined ? null : deltaE(labOf(rgbOf(colour)), labOf(rgbOf(target)));
  say(`  ${finish} ${colour}${delta === null ? ', not in the reference' : ` ${delta.toFixed(1)}`}`);
  if (delta !== null && delta > MAX_DELTA_E) problems.push(`Floor ${finish} differs by ${delta.toFixed(1)}, more than ${String(MAX_DELTA_E)}.`);
}
const worst = Math.max(...walls.map((w) => w.errorMm));
say(`Walls: ${String(walls.length)} measured, at most ${worst.toFixed(1)} mm off (one pixel is ${Math.max(...walls.map((w) => w.pixelMm)).toFixed(1)} mm).`);
if (walls.length === 0) problems.push('No wall could be measured.');
for (const w of walls) if (w.errorMm > MAX_WALL_MM) problems.push(`Wall ${w.id} is ${w.errorMm.toFixed(1)} mm off.`);

if (process.argv.includes('--write')) {
  writeFileSync(BASELINE, `${JSON.stringify(Object.fromEntries(Object.entries(views).map(([name, fields]) => [name, fields.join('')])), null, 1)}\n`);
  say('Wrote the baseline.');
} else {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, string>;
  say('Views, largest difference of a field to the baseline:');
  for (const name of new Set([...Object.keys(baseline), ...Object.keys(views)])) {
    const [before, now] = [baseline[name]?.match(/#[0-9a-f]{6}/g) ?? [], views[name] ?? []];
    const deltas = now.map((colour, i) => deltaE(labOf(rgbOf(colour)), labOf(rgbOf(before[i] ?? '#ff00ff'))));
    const largest = Math.max(...deltas, before.length === now.length ? 0 : Infinity);
    say(`  ${name} ${largest.toFixed(2)}`);
    if (largest > MAX_FIELD_DELTA_E) problems.push(`View ${name} changed in ${String(deltas.filter((d) => d > MAX_FIELD_DELTA_E).length)} fields. Look at work/picture/${name}.png.`);
  }
}
for (const problem of problems) say(`FAILED ${problem}`);
process.exitCode = problems.length > 0 ? 1 : 0;
