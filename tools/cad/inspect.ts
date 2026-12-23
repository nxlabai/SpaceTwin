/**
 * Reads a DXF file and lists its layers, blocks and problems.
 *
 *   node tools/cad/inspect.ts <drawing.dxf> [--out <folder>] [--encoding euc-kr]
 *
 * Writes layers.csv, blocks.csv and inspection.json next to the DXF file, or to --out.
 * The lists contain names from the drawing, so they belong in work/, which Git ignores.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { clean } from '../../src/cad/clean.ts';
import { readDxf } from '../../src/cad/dxf/read.ts';
import { flatten } from '../../src/cad/flatten.ts';
import { summariseBlocks, summariseLayers } from '../../src/cad/inventory.ts';
import type { Issue } from '../../src/cad/issues.ts';
import { print, readChunks, runAsTool, toCsv } from './common.ts';

/** Lines closer than this are the same line: 0.01 mm. */
const TOLERANCE_M = 1e-5;

export const inspectDxf = async (input: string, outDir: string, encoding?: string) => {
  const started = performance.now();
  const drawing = await readDxf(readChunks(input), encoding === undefined ? {} : { encoding });
  const read = performance.now();
  const flat = flatten(drawing);
  const flattened = performance.now();
  const unit = drawing.metresPerUnit ?? 0.001;
  const cleaned = clean(flat, TOLERANCE_M / unit);
  const layers = summariseLayers(drawing, flat);
  const blocks = summariseBlocks(drawing, flat);
  const done = performance.now();

  const byType: Record<string, number> = {};
  for (const layer of layers) for (const [type, n] of Object.entries(layer.counts)) byType[type] = (byType[type] ?? 0) + n;
  const report = {
    version: drawing.version,
    encoding: drawing.encoding,
    metresPerUnit: drawing.metresPerUnit,
    layers: { total: layers.length, frozenOrOff: layers.filter((l) => l.frozen || l.off).length, used: layers.filter((l) => l.visible > 0).length },
    blocks: { defined: drawing.blocks.size, placed: blocks.length, shapes: new Set(blocks.map((b) => b.shape)).size, placements: blocks.reduce((n, b) => n + b.placements, 0) },
    stored: Object.fromEntries(drawing.recordCounts),
    visible: byType,
    hidden: layers.reduce((n, l) => n + l.hidden, 0),
    paperSpace: drawing.paperSpaceCount,
    nesting: flat.maxDepth,
    defects: cleaned.counts,
    sizeM: cleaned.bounds ? { width: (cleaned.bounds[2] - cleaned.bounds[0]) * unit, depth: (cleaned.bounds[3] - cleaned.bounds[1]) * unit } : null,
    issues: [...drawing.issues, ...flat.issues] satisfies Issue[],
    seconds: { read: (read - started) / 1000, flatten: (flattened - read) / 1000, inventory: (done - flattened) / 1000 },
    peakMemoryMB: Math.round(process.resourceUsage().maxRSS / 1000),
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'layers.csv'), toCsv(
    ['layer', 'short_name', 'state', 'visible', 'hidden', 'types'],
    layers.map((l) => [l.name, l.shortName, [l.frozen ? 'frozen' : '', l.off ? 'off' : ''].filter(Boolean).join('+'), l.visible, l.hidden,
      Object.entries(l.counts).sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${String(n)}`).join('; ')]),
  ));
  await writeFile(join(outDir, 'blocks.csv'), toCsv(
    ['block', 'shape', 'placements', 'entities', 'width_m', 'depth_m'],
    blocks.map((b) => [b.name, b.shape, b.placements, b.entities, b.size ? (b.size[0] * unit).toFixed(3) : '', b.size ? (b.size[1] * unit).toFixed(3) : '']),
  ));
  await writeFile(join(outDir, 'inspection.json'), `${JSON.stringify(report, null, 2)}\n`);
  return report;
};

const ISSUE_TEXT: Readonly<Record<Issue['code'], string>> = {
  truncated: '파일이 끝까지 저장되지 않음', 'bad-number': '값이 잘못되어 제외', unsupported: '지원하지 않아 제외', ignored: '평면도에 필요 없어 제외',
  approximated: '근사로 처리', tilted: '기울어진 배치', 'clip-ignored': '블록 자르기를 적용하지 않음', 'external-reference': '외부참조가 파일 안에 없음',
  'missing-block': '블록 정의 없음', 'cyclic-block': '자기 자신을 포함하는 블록', 'too-deep': '중첩이 너무 깊음', orphan: '소속이 없어 제외',
  'no-units': '단위 정보 없음', 'no-code-page': '문자코드 정보 없음', 'unknown-code-page': '알 수 없는 문자코드',
};

await runAsTool(import.meta.url, async () => {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, encoding: { type: 'string' } } });
  const [input] = positionals;
  if (input === undefined) throw new Error('사용법: npm run cad:inspect -- <도면.dxf> [--out <폴더>] [--encoding euc-kr]');
  const outDir = resolve(values.out ?? dirname(input));
  const r = await inspectDxf(resolve(input), outDir, values.encoding);
  const list = (counts: Readonly<Record<string, number>>) => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${String(n)}`).join(', ');

  print(`형식 ${r.version ?? '알 수 없음'}, 문자코드 ${r.encoding}, 단위 ${r.metresPerUnit === null ? '없음(mm로 가정)' : `${String(r.metresPerUnit)} m`}`);
  print(`레이어 ${String(r.layers.total)}개(동결·꺼짐 ${String(r.layers.frozenOrOff)}, 사용 ${String(r.layers.used)}), 블록 정의 ${String(r.blocks.defined)}개`);
  print(`블록 배치 ${String(r.blocks.placements)}개, 배치된 정의 ${String(r.blocks.placed)}개(모양 ${String(r.blocks.shapes)}종), 중첩 ${String(r.nesting)}단계`);
  print(`보이는 객체: ${list(r.visible)}`);
  print(`숨은 객체 ${String(r.hidden)}개`);
  print(`정리 대상: 길이 없음 ${String(r.defects['zero-length'])}, 겹친 선 ${String(r.defects.duplicate)}, 멀리 벗어남 ${String(r.defects['far-away'])}`);
  if (r.sizeM) print(`객체가 놓인 범위(도면 밖 메모 포함): ${r.sizeM.width.toFixed(1)} × ${r.sizeM.depth.toFixed(1)} m`);
  for (const issue of r.issues) print(`  ${ISSUE_TEXT[issue.code]}: ${issue.subject} ${String(issue.count)}개`);
  print(`시간: 읽기 ${r.seconds.read.toFixed(1)}초, 펼치기 ${r.seconds.flatten.toFixed(1)}초, 목록 ${r.seconds.inventory.toFixed(1)}초, 최대 메모리 ${String(r.peakMemoryMB)} MB`);
  print(`저장: ${outDir}`);
});
