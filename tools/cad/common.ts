import { createReadStream, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CadError } from '../../src/cad/issues.ts';

export const print = (line = ''): void => { process.stdout.write(`${line}\n`); };

/** Messages of the reader, in the language of the people who run these tools. */
const REASONS: Readonly<Record<CadError['code'], string>> = {
  'is-dwg': 'DWG 파일입니다. 먼저 npm run cad:convert로 변환하세요.',
  'binary-dxf': '이진 DXF는 지원하지 않습니다. CAD에서 텍스트(ASCII) DXF로 저장하세요.',
  'not-dxf': 'DXF 파일이 아닙니다.',
  'bad-group-code': 'DXF 형식이 깨졌습니다.',
  'too-large': '펼친 객체가 너무 많습니다.',
  cancelled: '취소되었습니다.',
};

/** Runs a command-line tool when its file is started directly, not when a test imports it. */
export const runAsTool = async (moduleUrl: string, main: () => Promise<void>): Promise<void> => {
  const started = process.argv[1];
  if (started === undefined || realpathSync(started) !== fileURLToPath(moduleUrl)) return;
  try {
    await main();
  } catch (error) {
    const reason = error instanceof CadError ? `${REASONS[error.code]} (${error.message})` : error instanceof Error ? error.message : String(error);
    process.stderr.write(`오류: ${reason}\n`);
    process.exitCode = 1;
  }
};

export const readChunks = (path: string): AsyncIterable<Uint8Array> => createReadStream(path, { highWaterMark: 1 << 20 }) as AsyncIterable<Uint8Array>;

/** CSV that Excel opens with Korean text intact and without treating names as formulas. */
export const toCsv = (header: readonly string[], rows: readonly (readonly (string | number)[])[]): string => {
  const cell = (value: string | number): string => {
    if (typeof value === 'number') return String(value);
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
};
