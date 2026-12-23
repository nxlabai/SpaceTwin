/**
 * Finds walls, rooms, openings, furniture and machines in a DXF file.
 *
 *   node tools/cad/recognize.ts <drawing.dxf> [--profile <profile.json>] [--out <folder>] [--level L01] [--level-name 1층]
 *
 * Writes floor-plan.json, spaces.csv, review.csv, boundaries.csv, recognition.json and preview.svg next to the DXF file,
 * or to --out. They contain names from the drawing, so they belong in work/, which Git ignores.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { readDxf } from '../../src/cad/dxf/read.ts';
import { flatten } from '../../src/cad/flatten.ts';
import { KR_GENERIC } from '../../src/cad/profile/kr-generic.ts';
import { loadProfile } from '../../src/cad/profile/load.ts';
import { recognize } from '../../src/cad/recognize/recognize.ts';
import type { RecognizeOptions, ReviewCode } from '../../src/cad/recognize/recognize.ts';
import { spaceAreaM2 } from '../../src/core/schema/index.ts';
import { print, readChunks, runAsTool, toCsv } from './common.ts';
import { previewSvg } from './preview.ts';

/** Agreement from which an area the designer drew counts as found. */
const MATCH = 0.9;

export const REVIEW_TEXT: Readonly<Record<ReviewCode, string>> = {
  leak: '외부로 열린 곳을 닫았거나, 공간이 닫히지 않음', divided: '문 없이 이어진 두 공간을 좁은 곳에서 나눔', 'shared-space': '한 공간에 실명이 여러 개',
  'unnamed-space': '실명이 없는 공간', 'tag-without-space': '실명이 가리키는 공간을 찾지 못함', 'duplicate-number': '같은 실번호가 두 번 쓰임',
  'rough-outline': '윤곽을 도면 선에 맞추지 못해 근사함', 'door-without-wall': '문이 놓인 벽을 찾지 못함',
  'opening-without-two-spaces': '문이나 창의 양쪽 공간이 확인되지 않음', 'item-without-space': '가구나 설비가 공간 밖에 있음',
};

const conversionSchema = z.object({
  source: z.object({ version: z.string(), sha256: z.string() }),
  converter: z.object({ name: z.string(), version: z.string() }),
});

/** Where the drawing comes from. A DXF made by cad:convert keeps the identity of its DWG. */
const sourceOf = async (input: string, version: string, profileId: string): Promise<RecognizeOptions['source']> => {
  if (basename(input) === 'drawing.dxf') {
    const text = await readFile(join(dirname(input), 'conversion.json'), 'utf8').catch(() => null);
    const conversion = text === null ? null : conversionSchema.safeParse(JSON.parse(text)).data;
    if (conversion) return { format: 'dwg', version: conversion.source.version, sha256: conversion.source.sha256, converter: conversion.converter, profileId };
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(input)) hash.update(chunk as Uint8Array);
  return { format: 'dxf', version, sha256: hash.digest('hex'), profileId };
};

const countBy = <T>(list: readonly T[], key: (item: T) => string): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const item of list) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
};

export const recognizeDxf = async (input: string, outDir: string, options: { readonly profile?: string; readonly level?: RecognizeOptions['level'] } = {}) => {
  const started = performance.now();
  const profile = options.profile === undefined ? KR_GENERIC : loadProfile(JSON.parse(await readFile(options.profile, 'utf8')));
  const drawing = await readDxf(readChunks(input));
  const flat = flatten(drawing);
  const read = performance.now();
  const source = await sourceOf(input, drawing.version ?? 'unknown', profile.id);
  const result = recognize(drawing, { profile, source, ...(options.level ? { level: options.level } : {}) }, flat);
  const { plan, review, boundaries, counts } = result;
  const done = performance.now();

  const report = {
    profile: profile.id,
    spaces: plan.spaces.length,
    named: plan.spaces.filter((s) => s.sourceRef !== undefined).length,
    floorAreaM2: plan.spaces.reduce((sum, s) => sum + spaceAreaM2(s), 0),
    walls: plan.walls.length, columns: plan.columns.length, virtualBoundaries: plan.virtualBoundaries.length,
    openings: countBy(plan.openings, (o) => o.kind),
    items: countBy(plan.items, (i) => i.category),
    review: countBy(review, (r) => r.code),
    boundaries: { total: boundaries.length, matched: boundaries.filter((b) => b.f1 >= MATCH).length },
    counts,
    seconds: { read: (read - started) / 1000, recognize: (done - read) / 1000 },
    peakMemoryMB: Math.round(process.resourceUsage().maxRSS / 1000),
  };
  await mkdir(outDir, { recursive: true });
  const at = (p: readonly [number, number]) => [p[0].toFixed(3), p[1].toFixed(3)];
  await Promise.all([
    writeFile(join(outDir, 'floor-plan.json'), `${JSON.stringify(plan, null, 1)}\n`),
    writeFile(join(outDir, 'recognition.json'), `${JSON.stringify(report, null, 2)}\n`),
    writeFile(join(outDir, 'preview.svg'), previewSvg(plan, review)),
    writeFile(join(outDir, 'spaces.csv'), toCsv(
      ['id', 'number', 'name', 'name_en', 'area_m2', 'stated_area_m2', 'ceiling_m', 'ceiling_source'],
      plan.spaces.map((s) => [s.id, s.number ?? '', s.name.ko, s.name.en ?? '', spaceAreaM2(s).toFixed(2), s.statedAreaM2 ?? '', s.ceilingHeightM.value, s.ceilingHeightM.basis]),
    )),
    writeFile(join(outDir, 'review.csv'), toCsv(
      ['no', 'code', 'meaning', 'target', 'text', 'metres', 'x_m', 'y_m'],
      review.map((r, i) => [i + 1, r.code, REVIEW_TEXT[r.code], r.target ?? '', r.text ?? '', r.metres ?? '', ...at(r.at)]),
    )),
    writeFile(join(outDir, 'boundaries.csv'), toCsv(
      ['area_m2', 'x_m', 'y_m', 'space', 'f1'],
      boundaries.map((b) => [b.areaM2.toFixed(2), ...at(b.at), b.spaceId ?? '', b.f1.toFixed(3)]),
    )),
  ]);
  return report;
};

await runAsTool(import.meta.url, async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true, options: { out: { type: 'string' }, profile: { type: 'string' }, level: { type: 'string' }, 'level-name': { type: 'string' } },
  });
  const [input] = positionals;
  if (input === undefined) throw new Error('사용법: npm run cad:recognize -- <도면.dxf> [--profile <규칙.json>] [--out <폴더>] [--level L01] [--level-name 1층]');
  const outDir = resolve(values.out ?? dirname(input));
  const level = { id: values.level ?? 'L01', name: values['level-name'] ?? '1층', elevationM: 0 };
  const r = await recognizeDxf(resolve(input), outDir, { level, ...(values.profile === undefined ? {} : { profile: resolve(values.profile) }) });
  const list = (counts: Readonly<Record<string, number>>) => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${String(n)}`).join(', ') || '없음';

  print(`규칙 ${r.profile}: 공간 ${String(r.spaces)}개(실명 있음 ${String(r.named)}), 바닥 면적 합계 ${r.floorAreaM2.toFixed(1)} m²`);
  print(`벽 ${String(r.walls)}개, 기둥 ${String(r.columns)}개, 개구부: ${list(r.openings)}, 자동 경계 ${String(r.virtualBoundaries)}개`);
  print(`가구와 설비: ${list(r.items)}`);
  print(`실명 태그 ${String(r.counts.tags)}개, 이어 붙인 벽 끝 ${String(r.counts.closedGaps)}곳, 선 하나로 그린 벽 ${String(r.counts.singleLineWalls)}개, 분류 규칙이 없는 도형 ${String(r.counts.shapesWithoutCategory)}개`);
  if (r.boundaries.total > 0) print(`설계자가 그린 면적 경계 ${String(r.boundaries.total)}개 중 ${String(r.boundaries.matched)}개 일치(F1 ${String(MATCH)} 이상)`);
  for (const [code, n] of Object.entries(r.review)) print(`  확인 필요: ${REVIEW_TEXT[code as ReviewCode]} ${String(n)}건`);
  print(`시간: 읽기 ${r.seconds.read.toFixed(1)}초, 인식 ${r.seconds.recognize.toFixed(1)}초, 최대 메모리 ${String(r.peakMemoryMB)} MB`);
  print(`저장: ${outDir}`);
});
