import { stretchBounds } from './flatten.ts';
import type { FlatDrawing } from './flatten.ts';

export type Defect = 'zero-length' | 'duplicate' | 'far-away';

export interface CleanResult {
  /** 1 for shapes that recognition should use, 0 for defects. Nothing is deleted. */
  readonly usable: Uint8Array;
  readonly counts: Readonly<Record<Defect, number>>;
  /** Box around the usable shapes as [min x, min y, max x, max y], or null when there are none. */
  readonly bounds: readonly [number, number, number, number] | null;
}

/** Fewer shapes than this give no reliable idea of where the drawing is. */
const MIN_FOR_FAR = 100;

/** Marks lines without length, lines drawn twice on one layer, and shapes far outside the drawing. */
export const clean = (flat: FlatDrawing, tolerance: number): CleanResult => {
  const usable = new Uint8Array(flat.shapeCount).fill(1);
  const counts: Record<Defect, number> = { 'zero-length': 0, duplicate: 0, 'far-away': 0 };
  const reject = (i: number, defect: Defect) => {
    usable[i] = 0;
    counts[defect] += 1;
  };

  const boxes = new Float64Array(flat.shapeCount * 4);
  const seen = new Set<string>();
  const at = (array: ArrayLike<number>, i: number) => array[i] ?? 0;
  for (let i = 0; i < flat.shapeCount; i += 1) {
    const [first, last] = [at(flat.shapeStart, i), at(flat.shapeStart, i + 1)];
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let j = first; j < last; j += 1) {
      const b = stretchBounds(flat.data, at(flat.stretchStart, j), at(flat.stretchStart, j + 1));
      box[0] = Math.min(box[0], b[0]);
      box[1] = Math.min(box[1], b[1]);
      box[2] = Math.max(box[2], b[2]);
      box[3] = Math.max(box[3], b[3]);
    }
    boxes.set(box, i * 4);
    if (first === last || Math.hypot(box[2] - box[0], box[3] - box[1]) < tolerance) {
      reject(i, 'zero-length');
      continue;
    }
    if (flat.entities[at(flat.shapeEntity, i)]?.type !== 'LINE') continue;
    const start = at(flat.stretchStart, first);
    const round = (k: number) => String(Math.round(at(flat.data, start + k) / tolerance));
    const ends = [`${round(0)},${round(1)}`, `${round(2)},${round(3)}`].sort();
    const key = `${String(at(flat.shapeLayer, i))}:${ends.join(':')}`;
    if (seen.has(key)) reject(i, 'duplicate');
    else seen.add(key);
  }

  const usableIndices = () => Array.from(usable.keys()).filter((i) => usable[i] === 1);
  const indices = usableIndices();
  if (indices.length >= MIN_FOR_FAR) {
    // Nearly all shapes lie in the middle 98 %. Whatever is more than that width away belongs to no plan.
    const range = (axis: 0 | 1): [number, number] => {
      const centres = Float64Array.from(indices, (i) => (at(boxes, i * 4 + axis) + at(boxes, i * 4 + axis + 2)) / 2).sort();
      const [low, high] = [at(centres, Math.floor(centres.length * 0.01)), at(centres, Math.ceil(centres.length * 0.99) - 1)];
      return [low - (high - low), high + (high - low)];
    };
    const [x, y] = [range(0), range(1)];
    for (const i of indices) {
      if (at(boxes, i * 4 + 2) < x[0] || at(boxes, i * 4) > x[1] || at(boxes, i * 4 + 3) < y[0] || at(boxes, i * 4 + 1) > y[1]) reject(i, 'far-away');
    }
  }
  const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of usableIndices()) {
    bounds[0] = Math.min(bounds[0], at(boxes, i * 4));
    bounds[1] = Math.min(bounds[1], at(boxes, i * 4 + 1));
    bounds[2] = Math.max(bounds[2], at(boxes, i * 4 + 2));
    bounds[3] = Math.max(bounds[3], at(boxes, i * 4 + 3));
  }
  return { usable, counts, bounds: bounds[0] === Infinity ? null : bounds };
};
