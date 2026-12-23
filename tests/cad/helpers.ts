import { readFileSync } from 'node:fs';
import { readDxf } from '../../src/cad/dxf/read.ts';
import type { ReadOptions } from '../../src/cad/dxf/read.ts';

export const fixture = (name: string): Uint8Array => readFileSync(new URL(`../fixtures/cad/${name}`, import.meta.url));

/** Cuts a file into pieces, so that lines and multi-byte characters are split between them. */
export const pieces = (bytes: Uint8Array, size: number): Uint8Array[] =>
  Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));

type Tag = readonly [number, string | number];
export const dxf = (...tags: readonly Tag[]): string => tags.map(([code, value]) => `${String(code)}\n${String(value)}\n`).join('');

export const section = (name: string, ...tags: readonly Tag[]): string => dxf([0, 'SECTION'], [2, name], ...tags, [0, 'ENDSEC']);
export const HEADER = section('HEADER', [9, '$ACADVER'], [1, 'AC1015'], [9, '$DWGCODEPAGE'], [3, 'ANSI_1252'], [9, '$INSUNITS'], [70, 4]);
export const EOF = dxf([0, 'EOF']);
export const line = (handle: string, x1: number, y1: number, x2: number, y2: number, layer = '0'): readonly Tag[] =>
  [[0, 'LINE'], [5, handle], [8, layer], [10, x1], [20, y1], [11, x2], [21, y2]];
export const insert = (handle: string, block: string, x: number, y: number, ...more: readonly Tag[]): readonly Tag[] =>
  [[0, 'INSERT'], [5, handle], [8, '0'], [2, block], [10, x], [20, y], ...more];
export const block = (name: string, ...tags: readonly Tag[]): readonly Tag[] =>
  [[0, 'BLOCK'], [2, name], [10, 0], [20, 0], ...tags, [0, 'ENDBLK']];

export const read = (text: string, options?: ReadOptions) => readDxf([new TextEncoder().encode(text)], options);
