import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toCsv } from '../../tools/cad/common.ts';
import { convertDwg } from '../../tools/cad/convert.ts';
import { inspectDxf } from '../../tools/cad/inspect.ts';

const FIXTURE = fileURLToPath(new URL('../fixtures/cad/plan-r2000-cp949.dxf', import.meta.url));
const folder = () => mkdtempSync(join(tmpdir(), 'spacetwin-'));

/** Programs that behave like dwg2dxf and dwgread, so that the test needs no LibreDWG. */
const fakeConverter = (dir: string, convert: string, log: string): string => {
  const program = (name: string, body: string) => {
    const path = join(dir, name);
    writeFileSync(path, `#!/usr/bin/env node\nconst fs = require('node:fs');\nconst args = process.argv.slice(2);\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  program('dwgread', `process.stderr.write(${JSON.stringify(log)});`);
  return program('dwg2dxf', `if (args[0] === '--version') console.log('dwg2dxf 0.15');\nelse { ${convert} }`);
};
const dwg = (dir: string) => {
  const path = join(dir, '도면 원본.dwg');
  writeFileSync(path, 'AC1015\0\0 synthetic');
  return path;
};
const COPY = `const out = args[args.indexOf('-o') + 1]; fs.copyFileSync(${JSON.stringify(FIXTURE)}, out); console.error('Warning: something');`;

describe.skipIf(process.platform === 'win32')('conversion', () => {
  it('converts a copy, compares entity counts and leaves only results', async () => {
    const [dir, out] = [folder(), folder()];
    const log = 'Add entity LINE [0] x\nAdd entity LINE\nAdd entity POLYLINE_2D\nAdd entity VERTEX_2D\nAdd entity MINSERT\nAdd object LAYER\n';
    const report = await convertDwg(dwg(dir), out, fakeConverter(dir, COPY, log));
    expect(report.source).toMatchObject({ version: 'AC1015', release: '2000', bytes: 18 });
    expect(report.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.converter).toEqual({ name: 'LibreDWG', version: '0.15' });
    expect(report.converterMessages).toBe(1);
    const count = (type: string) => report.counts.find((c) => c.type === type);
    expect(count('LINE')).toEqual({ type: 'LINE', before: 2, after: 8 });
    expect(count('INSERT')?.before).toBe(1);
    expect(count('POLYLINE')?.before).toBe(1);
    expect(readdirSync(out).sort()).toEqual(['conversion.json', 'conversion.log', 'drawing.dxf']);
    expect(readFileSync(join(out, 'conversion.json'), 'utf8')).not.toContain('도면 원본');
    expect(readFileSync(join(dir, '도면 원본.dwg'), 'utf8')).toBe('AC1015\0\0 synthetic');
  });

  it('says that it could not compare when dwgread prints nothing useful', async () => {
    const [dir, out] = [folder(), folder()];
    const report = await convertDwg(dwg(dir), out, fakeConverter(dir, COPY, 'other format\n'));
    expect(report.counts.every((c) => c.before === null)).toBe(true);
  });

  it('removes partial results when the converter fails', async () => {
    const [dir, out] = [folder(), folder()];
    const failing = `fs.writeFileSync(args[args.indexOf('-o') + 1], 'partial'); process.exit(1);`;
    await expect(convertDwg(dwg(dir), out, fakeConverter(dir, failing, ''))).rejects.toThrow();
    expect(readdirSync(out)).toEqual([]);
  });

  it('explains a missing or blocked converter', async () => {
    const [dir, out] = [folder(), folder()];
    await expect(convertDwg(dwg(dir), out, join(dir, 'nothing'))).rejects.toThrow('변환기를 찾을 수 없습니다');
    writeFileSync(join(dir, 'blocked'), '', { mode: 0o644 });
    await expect(convertDwg(dwg(dir), out, join(dir, 'blocked'))).rejects.toThrow('스마트 앱 컨트롤');
  });

  it('refuses files that are not DWG', async () => {
    await expect(convertDwg(FIXTURE, folder(), 'dwg2dxf')).rejects.toThrow('이미 DXF');
  });
});

it('writes the inventories of a drawing', async () => {
  const out = folder();
  const report = await inspectDxf(FIXTURE, out);
  expect(report).toMatchObject({ version: 'AC1015', encoding: 'euc-kr', metresPerUnit: 0.001, blocks: { placed: 2, placements: 17 }, nesting: 2 });
  expect(readFileSync(join(out, 'layers.csv'), 'utf8')).toMatch(/^\uFEFFlayer,short_name,state/);
  expect(readFileSync(join(out, 'layers.csv'), 'utf8')).toContain('XREF$0$A-DOOR,A-DOOR,');
  expect(readFileSync(join(out, 'blocks.csv'), 'utf8').split('\r\n')).toHaveLength(4);
});

it('writes CSV cells that no spreadsheet runs as a formula', () => {
  expect(toCsv(['a'], [['=1+1'], ['@REV'], ['x,"y"'], [-1]])).toBe('\uFEFFa\r\n\'=1+1\r\n\'@REV\r\n"x,""y"""\r\n-1\r\n');
});
