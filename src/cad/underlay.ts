import type { Source } from './recognize/classify.ts';
import type { Category } from './profile/profile.ts';
import { shortLayerName } from './inventory.ts';

/** Lines of the drawing in plan metres, to be shown faintly under the plan. Kept in one array because there can be a million. */
export interface Underlay {
  /** x1 y1 x2 y2 for each line. */
  readonly lines: Float32Array;
  /** Lines with the same layer and meaning stand together: from line `start` up to, not including, `end`. */
  readonly groups: readonly { readonly layer: number; readonly category: Category | null; readonly start: number; readonly end: number }[];
  readonly layers: readonly LayerInfo[];
}
export interface LayerInfo {
  readonly name: string;
  /** Without the name of the referenced drawing it comes from. */
  readonly shortName: string;
  /** By the rules of the profile. */
  readonly category: Category | null;
  /** Shapes and texts. A layer of room names has only texts. */
  readonly objects: number;
}

export const underlayOf = (source: Source): Underlay => {
  const { drawing, flat } = source;
  const counts = drawing.layers.map(() => 0);
  const members = new Map<string, { readonly layer: number; readonly category: Category | null; readonly shapes: number[] }>();
  flat.shapeLayer.forEach((layer, shape) => {
    counts[layer] = (counts[layer] ?? 0) + 1;
    // Hatching would hide the lines it fills.
    if (source.entity(shape)?.type === 'HATCH') return;
    const category = source.shapes[shape] ?? null;
    const key = `${String(layer)} ${category ?? ''}`;
    const own = members.get(key);
    if (own) own.shapes.push(shape);
    else members.set(key, { layer, category, shapes: [shape] });
  });
  for (const { layer } of flat.texts) counts[layer] = (counts[layer] ?? 0) + 1;
  let lines = new Float32Array(4096);
  let count = 0;
  const groups = [...members.values()].map(({ layer, category, shapes }) => {
    const start = count;
    for (const shape of shapes) {
      for (const stretch of source.stretches(shape)) {
        for (let i = 1; i < stretch.length; i += 1) {
          const [a, b] = [stretch[i - 1], stretch[i]];
          if (!a || !b) continue;
          if (count * 4 === lines.length) {
            const larger = new Float32Array(lines.length * 2);
            larger.set(lines);
            lines = larger;
          }
          lines.set([a[0], a[1], b[0], b[1]], count * 4);
          count += 1;
        }
      }
    }
    return { layer, category, start, end: count };
  });
  return {
    lines: lines.slice(0, count * 4), groups: groups.filter((g) => g.end > g.start),
    layers: drawing.layers.map(({ name }, i) => ({ name, shortName: shortLayerName(name), category: source.layers[i] ?? null, objects: counts[i] ?? 0 })),
  };
};
