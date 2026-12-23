import { nameKey } from './drawing.ts';
import type { CadDrawing, Entity } from './drawing.ts';
import { flatten, stretchBounds } from './flatten.ts';
import type { FlatDrawing } from './flatten.ts';

export interface LayerSummary {
  readonly name: string;
  /** Name without the prefix that binding an external reference adds. Profiles match this. */
  readonly shortName: string;
  readonly frozen: boolean;
  readonly off: boolean;
  /** Visible objects by entity type after expanding blocks. */
  readonly counts: Readonly<Record<string, number>>;
  readonly visible: number;
  readonly hidden: number;
}

export interface BlockSummary {
  readonly name: string;
  /** Hash of the drawn content. The same picture has the same hash in every file, whatever the block is called. */
  readonly shape: string;
  /** Visible placements, nested ones included. */
  readonly placements: number;
  readonly entities: number;
  /** Width and depth of the definition in drawing units, or null when nothing is drawn. */
  readonly size: readonly [number, number] | null;
}

export const shortLayerName = (name: string): string => name.replace(/^.*(\$\d+\$|\|)/, '');

export const summariseLayers = (drawing: CadDrawing, flat: FlatDrawing): LayerSummary[] => {
  const counts = drawing.layers.map((): Record<string, number> => ({}));
  const count = (layer: number, type: string) => {
    const of = counts[layer];
    if (of) of[type] = (of[type] ?? 0) + 1;
  };
  flat.shapeLayer.forEach((layer, i) => { count(layer, flat.entities[flat.shapeEntity[i] ?? 0]?.type ?? ''); });
  for (const t of flat.texts) count(t.layer, 'TEXT');
  for (const p of flat.placements) count(p.layer, p.entity.type);
  return drawing.layers.map((layer, i) => ({
    name: layer.name,
    shortName: shortLayerName(layer.name),
    frozen: layer.frozen,
    off: layer.off,
    counts: counts[i] ?? {},
    visible: Object.values(counts[i] ?? {}).reduce((a, b) => a + b, 0),
    hidden: flat.hidden.get(i) ?? 0,
  }));
};

/** Two independent 32-bit hashes of a string as 16 hexadecimal digits. Not for security. */
const hash = (text: string): string => {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
};

/** Coordinates that differ by less than this do not make a different shape. */
const SHAPE_STEP_M = 1e-4;

/** Returns a function that gives the shape hash of a block by its key. */
export const blockShapes = (drawing: CadDrawing): (key: string) => string => {
  const perUnit = (drawing.metresPerUnit ?? 0.001) / SHAPE_STEP_M;
  const shapes = new Map<string, string>();

  const shapeOf = (key: string): string => {
    const known = shapes.get(key);
    if (known !== undefined) return known;
    // Stands in for the block while it is open, so that a cycle ends.
    shapes.set(key, 'cyclic');
    const block = drawing.blocks.get(key);
    if (!block) return 'missing';
    const [bx, by] = block.base;
    const signature = (e: Entity): string => {
      const round = (n: number) => String(Math.round(n * perUnit) || 0);
      const point = (x = 0, y = 0) => `${round(x - bx)},${round(y - by)}`;
      const vector = (x = 0, y = 0) => `${round(x)},${round(y)}`;
      if (e.kind === 'text') return `text ${e.text} ${point(e.at[0], e.at[1])}`;
      if (e.kind === 'insert') {
        const m = e.matrix;
        const turn = [m[0], m[1], m[4], m[5]].map((n) => n.toFixed(4)).join(',');
        return `insert ${shapeOf(nameKey(e.block))} ${turn} ${point(m[3], m[7])} ${String(e.columns)}x${String(e.rows)}`;
      }
      return `${e.type} ${e.stretches.map((s) => (s.length === 6
        ? `${point(s[0], s[1])} ${point(s[3], s[4])}`
        : `${point(s[0], s[1])} ${vector(s[3], s[4])} ${vector(s[6], s[7])} ${(s[9] ?? 0).toFixed(4)} ${(s[10] ?? 0).toFixed(4)}`)).join(';')}`;
    };
    // Sorted, because the drawing order can change without changing the picture.
    const result = hash(block.entities.map(signature).sort().join('\n'));
    shapes.set(key, result);
    return result;
  };
  return shapeOf;
};

export const summariseBlocks = (drawing: CadDrawing, flat: FlatDrawing): BlockSummary[] => {
  const shapeOf = blockShapes(drawing);
  const placements = new Map<string, number>();
  // The picture of a dimension and the arrowheads in it are not objects of the plan. Parents come before children.
  const annotation: boolean[] = [];
  for (const p of flat.placements) {
    const partOfDimension = p.entity.type !== 'INSERT' || annotation[p.parent] === true;
    annotation.push(partOfDimension);
    if (partOfDimension) continue;
    const key = nameKey(p.entity.block);
    placements.set(key, (placements.get(key) ?? 0) + 1);
  }
  return [...placements].map(([key, count]) => {
    const block = drawing.blocks.get(key);
    const content = flatten({ ...drawing, modelSpace: block?.entities ?? [] });
    const box = [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number];
    for (let j = 0; j + 1 < content.stretchStart.length; j += 1) {
      const b = stretchBounds(content.data, content.stretchStart[j] ?? 0, content.stretchStart[j + 1] ?? 0);
      box[0] = Math.min(box[0], b[0]);
      box[1] = Math.min(box[1], b[1]);
      box[2] = Math.max(box[2], b[2]);
      box[3] = Math.max(box[3], b[3]);
    }
    return {
      name: block?.name ?? key,
      shape: shapeOf(key),
      placements: count,
      entities: block?.entities.length ?? 0,
      size: box[0] === Infinity ? null : [box[2] - box[0], box[3] - box[1]] as const,
    };
  }).sort((a, b) => b.placements - a.placements);
};
