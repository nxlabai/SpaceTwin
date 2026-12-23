/**
 * Converts a DWG file to DXF with LibreDWG and reports every object that did not survive.
 *
 *   node tools/cad/convert.ts <drawing.dwg> [--out <folder>] [--converter <path to dwg2dxf>]
 *
 * LibreDWG (GPL-3.0) is a separate program that the user downloads; it is not part of this repository.
 * The source file is only read. Results go to work/, which Git ignores.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs, promisify } from 'node:util';
import { readDxf } from '../../src/cad/dxf/read.ts';
import { detectFormat, releaseOf } from '../../src/cad/format.ts';
import type { Issue } from '../../src/cad/issues.ts';
import { print, readChunks, runAsTool } from './common.ts';

const TIMEOUT_MS = 10 * 60 * 1000;

export interface ConversionReport {
  readonly source: { readonly version: string; readonly release: string | null; readonly bytes: number; readonly sha256: string };
  readonly converter: { readonly name: string; readonly version: string };
  readonly convertedAt: string;
  readonly dxfBytes: number;
  /** Entities by type. `before` is null when the DWG could not be counted. */
  readonly counts: readonly { readonly type: string; readonly before: number | null; readonly after: number }[];
  readonly converterMessages: number;
  readonly issues: readonly Issue[];
}

/** Where a type is stored under another name in the DWG than in the DXF. */
const dxfType = (name: string): string => {
  const plain = name.replace(/^_/, '');
  if (plain.startsWith('DIMENSION_')) return 'DIMENSION';
  if (plain.startsWith('VERTEX_')) return 'VERTEX';
  if (plain.startsWith('POLYLINE_')) return 'POLYLINE';
  return plain === 'MINSERT' ? 'INSERT' : plain;
};

/** Counts entities in the DWG from the log of dwgread. Null when dwgread is missing or prints another format. */
const countEntities = async (dwgread: string, file: string, cwd: string): Promise<Map<string, number> | null> => {
  const counts = new Map<string, number>();
  const child = spawn(dwgread, ['-v3', file], { cwd, stdio: ['ignore', 'ignore', 'pipe'], timeout: TIMEOUT_MS });
  const finished = new Promise<boolean>((done) => {
    child.once('error', () => { done(false); });
    child.once('close', (code) => { done(code === 0); });
  });
  for await (const row of createInterface({ input: child.stderr })) {
    const type = /^Add entity (\w+)/.exec(row)?.[1];
    if (type) counts.set(dxfType(type), (counts.get(dxfType(type)) ?? 0) + 1);
  }
  return (await finished) && counts.size > 0 ? counts : null;
};

const run = promisify(execFile);

export const convertDwg = async (input: string, outDir: string, converter: string): Promise<ConversionReport> => {
  const bytes = await readFile(input);
  const format = detectFormat(bytes);
  if (format.kind !== 'dwg') {
    throw new Error(format.kind === 'dxf' ? '이미 DXF 파일입니다. npm run cad:inspect를 바로 사용하세요.' : 'DWG 파일이 아닙니다.');
  }
  await mkdir(outDir, { recursive: true });
  // The converter gets a plain name in its working folder, because it can fail on Korean paths under Windows.
  const [copy, partial] = ['source.tmp.dwg', 'drawing.tmp.dxf'];
  try {
    await copyFile(input, join(outDir, copy));
    const version = await run(converter, ['--version'], { timeout: 30_000 }).catch((error: unknown) => {
      const code = (error as NodeJS.ErrnoException).code;
      throw new Error(code === 'ENOENT'
        ? `변환기를 찾을 수 없습니다: ${converter}`
        : `변환기를 실행할 수 없습니다(${String(code)}). Windows 스마트 앱 컨트롤이나 백신이 서명 없는 프로그램을 막았는지 확인하세요.`);
    });
    const [log, before] = await Promise.all([
      run(converter, ['-v1', '-y', '-o', partial, copy], { cwd: outDir, timeout: TIMEOUT_MS, maxBuffer: 1 << 28 }),
      countEntities(join(dirname(converter), `dwgread${extname(converter)}`), copy, outDir),
    ]);
    const drawing = await readDxf(readChunks(join(outDir, partial)));
    await rename(join(outDir, partial), join(outDir, 'drawing.dxf'));
    const types = [...new Set([...(before?.keys() ?? []), ...drawing.recordCounts.keys()])].sort();
    const report: ConversionReport = {
      source: {
        version: format.version, release: releaseOf(format.version), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      },
      converter: { name: 'LibreDWG', version: /\d+(\.\d+)+/.exec(version.stdout)?.[0] ?? version.stdout.trim() },
      convertedAt: new Date().toISOString(),
      dxfBytes: (await stat(join(outDir, 'drawing.dxf'))).size,
      counts: types.map((type) => ({ type, before: before ? before.get(type) ?? 0 : null, after: drawing.recordCounts.get(type) ?? 0 })),
      converterMessages: log.stderr.split('\n').filter((row) => /^(Warning|ERROR)/.test(row)).length,
      issues: drawing.issues,
    };
    await writeFile(join(outDir, 'conversion.log'), log.stderr);
    await writeFile(join(outDir, 'conversion.json'), `${JSON.stringify(report, null, 2)}\n`);
    return report;
  } finally {
    await Promise.all([copy, partial].map((name) => rm(join(outDir, name), { force: true })));
  }
};

/** Looks in the folder where the instructions tell the user to unpack LibreDWG, then relies on PATH. */
const findConverter = async (): Promise<string> => {
  const files = await readdir('work/tools', { recursive: true }).catch((): string[] => []);
  const found = files.find((path) => /(^|[\\/])dwg2dxf(\.exe)?$/.test(path));
  return found === undefined ? 'dwg2dxf' : resolve('work/tools', found);
};

await runAsTool(import.meta.url, async () => {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, converter: { type: 'string' } } });
  const [input] = positionals;
  if (input === undefined) throw new Error('사용법: npm run cad:convert -- <도면.dwg> [--out <폴더>] [--converter <dwg2dxf 경로>]');
  const outDir = resolve(values.out ?? 'work/cad');
  const report = await convertDwg(resolve(input), outDir, values.converter ? resolve(values.converter) : await findConverter());

  print(`원본: AutoCAD ${report.source.release ?? report.source.version} 형식, ${(report.source.bytes / 1e6).toFixed(1)} MB`);
  print(`결과: ${join(outDir, 'drawing.dxf')}, ${(report.dxfBytes / 1e6).toFixed(1)} MB (LibreDWG ${report.converter.version})`);
  const lost = report.counts.filter((c) => c.before !== null && c.before !== c.after);
  if (report.counts.every((c) => c.before === null)) print('주의: 변환 전 객체 수를 셀 수 없어 손실을 확인하지 못했습니다. dwgread가 dwg2dxf와 같은 폴더에 있어야 합니다.');
  else if (lost.length === 0) print(`객체 ${String(report.counts.reduce((sum, c) => sum + c.after, 0))}개: 종류별 개수가 변환 전후로 같습니다.`);
  for (const c of lost) print(`주의: ${c.type} ${String(c.before)}개 → ${String(c.after)}개`);
  if (report.converterMessages > 0) print(`변환기 경고 ${String(report.converterMessages)}개: ${join(outDir, 'conversion.log')}`);
});
