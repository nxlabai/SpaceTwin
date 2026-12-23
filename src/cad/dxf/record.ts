import type { Vec3 } from '../matrix.ts';
import { unescapeUnicode } from './text.ts';

/** Thrown when a record cannot be used. The reader drops the record and reports it. */
export class BadRecord extends Error {}

/**
 * Copies a string out of the text it was cut from. Engines keep the whole source text
 * alive for a slice, so a stored layer name could otherwise hold on to a file chunk.
 */
const detach = (s: string): string => JSON.parse(JSON.stringify(s)) as string;

/** The tags of one DXF record, from its "0" tag up to the next. Reused for every record. */
export class TagRecord {
  type = '';
  readonly codes: number[] = [];
  readonly values: string[] = [];

  reset(type: string): void {
    this.type = type;
    this.codes.length = 0;
    this.values.length = 0;
  }

  push(code: number, value: string): void {
    this.codes.push(code);
    this.values.push(value);
  }

  get handle(): string {
    return this.raw(5)?.trim() ?? '';
  }

  /** Value of the first tag with this code at or after `from`. */
  raw(code: number, from = 0): string | undefined {
    const i = this.codes.indexOf(code, from);
    return i < 0 ? undefined : this.values[i];
  }

  name(code: number): string {
    const value = this.raw(code);
    if (value === undefined) throw new BadRecord(`group ${String(code)} is missing`);
    return detach(unescapeUnicode(value));
  }

  numberAt(index: number): number {
    const value = this.values[index];
    const n = value === undefined || value.trim() === '' ? Number.NaN : Number(value);
    if (!Number.isFinite(n)) throw new BadRecord(`group ${String(this.codes[index])} is not a number`);
    return n;
  }

  /** Number of the first tag with this code. Without a default the tag is required. */
  number(code: number, fallback?: number, from = 0): number {
    const i = this.codes.indexOf(code, from);
    if (i >= 0) return this.numberAt(i);
    if (fallback === undefined) throw new BadRecord(`group ${String(code)} is missing`);
    return fallback;
  }

  numbers(code: number): number[] {
    const out: number[] = [];
    this.codes.forEach((c, i) => {
      if (c === code) out.push(this.numberAt(i));
    });
    return out;
  }

  /** Point stored as `code`, `code + 10` and `code + 20`. */
  point(code: number, fallback?: Vec3): Vec3 {
    const i = this.codes.indexOf(code);
    if (i < 0 && fallback) return fallback;
    return [this.number(code), this.number(code + 10), this.number(code + 20, 0)];
  }

  /** Every point that starts with `code`, in file order. */
  points(code: number): Vec3[] {
    const out: [number, number, number][] = [];
    this.codes.forEach((c, i) => {
      if (c === code) out.push([this.numberAt(i), Number.NaN, 0]);
      const p = out.at(-1);
      if (p && c === code + 10) p[1] = this.numberAt(i);
      if (p && c === code + 20) p[2] = this.numberAt(i);
    });
    if (out.some((p) => Number.isNaN(p[1]))) throw new BadRecord(`group ${String(code + 10)} is missing`);
    return out;
  }
}

/** Joins text pieces that a record splits over several tags. */
export const joined = (record: TagRecord, piece: number, last: number): string => {
  let text = '';
  record.codes.forEach((code, i) => {
    if (code === piece || code === last) text += record.values[i] ?? '';
  });
  return detach(text);
};
