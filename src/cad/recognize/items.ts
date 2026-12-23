import type { Point } from '../../core/geometry.ts';
import type { ItemShape } from '../../core/schema/index.ts';
import { sourcePath } from '../flatten.ts';
import type { Category } from '../profile/profile.ts';
import type { Source } from './classify.ts';
import { BoxIndex, Groups, boxOf, convexHull } from './segments.ts';
import type { Box } from './segments.ts';
import { drawnBodies } from './shapes.ts';

const ITEM_CATEGORIES = ['furniture', 'fixture', 'equipment', 'lighting'] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];
const isItem = (c: Category | null | undefined): c is ItemCategory => ITEM_CATEGORIES.some((k) => k === c);

export interface FoundItem {
  readonly category: ItemCategory;
  /** Shape hash of the block, or `loose:` and a handle for lines that belong to no block. */
  readonly definitionId: string;
  readonly centre: Point;
  readonly rotationDeg: number;
  readonly mirrored: boolean;
  readonly widthM: number;
  readonly depthM: number;
  readonly sourceRef: readonly string[];
}
export interface FoundColumn {
  readonly outline: readonly Point[];
  readonly shapes: readonly number[];
}

/** Drawn lines this close belong to the same machine or column. */
const LINK_M = 0.1;

/** Joins shapes that lie within about `LINK_M` of each other. */
const clusters = (points: readonly (readonly Point[])[]): number[][] => {
  const groups = new Groups(points.length);
  const cells = new Map<string, number>();
  points.forEach((list, i) => {
    list.forEach(([x, y], k) => {
      const [px, py] = k % 2 === 1 ? list[k - 1] ?? [x, y] : [x, y];
      const steps = Math.ceil(Math.hypot(x - px, y - py) / LINK_M);
      for (let s = 0; s <= steps; s += 1) {
        const t = steps === 0 ? 0 : s / steps;
        const [cx, cy] = [Math.floor((px + (x - px) * t) / LINK_M), Math.floor((py + (y - py) * t) / LINK_M)];
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [1, -1]] as const) {
          const other = cells.get(`${String(cx + dx)},${String(cy + dy)}`);
          if (other !== undefined) groups.join(i, other);
        }
        cells.set(`${String(cx)},${String(cy)}`, i);
      }
    });
  });
  return groups.lists();
};

/** Ends of the drawn stretches of a shape, in pairs. */
const pairs = (source: Source, shape: number): Point[] =>
  source.stretches(shape).flatMap((list) => list.slice(1).flatMap((b, k): Point[] => [list[k] ?? b, b]));

export const findColumns = (source: Source): FoundColumn[] => {
  const shapes = source.indices('column');
  const points = shapes.map((i) => pairs(source, i));
  const limit = source.profile.limitsM.columnSize;
  // Grid lines and long beams share the layer; they would join the columns they pass.
  const small = shapes.map((_, i) => i).filter((i) => {
    const [x0, y0, x1, y1] = boxOf(points[i] ?? []);
    return x1 - x0 <= limit && y1 - y0 <= limit;
  });
  return clusters(small.map((i) => points[i] ?? [])).flatMap((list): FoundColumn[] => {
    const own = list.map((k) => small[k] ?? 0);
    const outline = convexHull(own.flatMap((i) => points[i] ?? []));
    const [x0, y0, x1, y1] = boxOf(outline);
    const [short, long] = [Math.min(x1 - x0, y1 - y0), Math.max(x1 - x0, y1 - y0)];
    return outline.length >= 3 && short >= 0.08 && long <= limit ? [{ outline, shapes: own.map((i) => shapes[i] ?? 0) }] : [];
  });
};

/** Smallest rectangle around a convex outline, in any direction. */
const rectangle = (hull: readonly Point[]): { readonly centre: Point; readonly angle: number; readonly w: number; readonly d: number } | null => {
  let best: { centre: Point; angle: number; w: number; d: number } | null = null;
  hull.forEach(([ax, ay], i) => {
    const [bx, by] = hull[(i + 1) % hull.length] ?? [ax, ay];
    // Quarter turns give the same rectangle; keep the one closest to the axes of the drawing.
    const raw = Math.atan2(by - ay, bx - ax);
    const angle = raw - Math.round(raw / (Math.PI / 2)) * (Math.PI / 2);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [x0, y0, x1, y1] = boxOf(hull.map(([x, y]): Point => [x * c + y * s, -x * s + y * c]));
    const [u, v, w, d] = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
    if (!best || w * d < best.w * best.d * (1 - 1e-6)) best = { centre: [u * c - v * s, u * s + v * c], angle, w, d };
  });
  return best;
};

const inside = (hull: readonly Point[], [x, y]: Point): boolean => hull.every(([ax, ay], i) => {
  const [bx, by] = hull[(i + 1) % hull.length] ?? [ax, ay];
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= -1e-9;
});

/**
 * Furniture, fixtures and machines: the outermost block that is one, and clusters of lines outside such blocks.
 * Each definition comes with its shape, read where it is first placed.
 */
export const findItems = (source: Source): { readonly items: FoundItem[]; readonly shapes: ReadonlyMap<string, ItemShape> } => {
  const { flat } = source;
  const shapesOfDefinitions = new Map<string, ItemShape>();
  /** `local` turns plan points into those of the item. */
  const readShape = (definitionId: string, points: readonly Point[], widthM: number, depthM: number, local: (p: Point) => Point) => {
    if (shapesOfDefinitions.has(definitionId)) return;
    const bodies = drawnBodies(points.map(local), widthM, depthM);
    if (bodies.length > 0) shapesOfDefinitions.set(definitionId, { definitionId, widthM: Math.round(widthM * 1e6) / 1e6, depthM: Math.round(depthM * 1e6) / 1e6, bodies });
  };
  const shapesOf: number[][] = flat.placements.map(() => []);
  const childrenOf: number[][] = flat.placements.map(() => []);
  const top: number[] = [];
  flat.placements.forEach((p, i) => { (childrenOf[p.parent] ?? top).push(i); });
  flat.shapePlacement.forEach((p, i) => { if (source.shapes[i] !== 'ignore') shapesOf[p]?.push(i); });
  const content = (p: number): number[] => [...shapesOf[p] ?? [], ...(childrenOf[p] ?? []).flatMap(content)];

  const items: FoundItem[] = [];
  const consumed = new Set<number>();
  const visit = (p: number): void => {
    const placement = flat.placements[p];
    if (!placement || source.placements[p] === 'ignore') return;
    const shapes = content(p);
    if (shapes.length === 0) return;
    let category = source.placements[p];
    if (!isItem(category)) {
      // Blocks are often inserted on layer 0 while their lines say what they are.
      category = ITEM_CATEGORIES.find((c) => shapes.filter((i) => source.shapes[i] === c).length >= 0.8 * shapes.length) ?? null;
    }
    const m = placement.matrix;
    const mirrored = m[0] * m[5] - m[1] * m[4] < 0;
    const angle = Math.atan2(m[4], m[0]);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    if (isItem(category)) {
      // Measured along the axes of the block, so that a turned desk keeps its width.
      const drawn = shapes.flatMap((i) => pairs(source, i));
      const box: Box = boxOf(drawn.map(([x, y]): Point => [x * c + y * s, -x * s + y * c]));
      const [w, d] = [box[2] - box[0], box[3] - box[1]];
      if (Math.max(w, d) <= source.profile.limitsM.itemSize) {
        for (const i of shapes) consumed.add(i);
        if (Math.min(w, d) < 0.02) return;
        const [u, v] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
        const definitionId = source.definition(p);
        readShape(definitionId, drawn, w, d, ([x, y]) => [x * c + y * s - u, (-x * s + y * c - v) * (mirrored ? -1 : 1)]);
        items.push({
          category, definitionId, centre: [u * c - v * s, u * s + v * c], rotationDeg: (angle * 180) / Math.PI, mirrored, widthM: w, depthM: d,
          sourceRef: sourcePath(flat, placement.parent, placement.entity.handle),
        });
        return;
      }
    }
    for (const child of childrenOf[p] ?? []) visit(child);
  };
  for (const p of top) visit(p);

  for (const category of ITEM_CATEGORIES) {
    const shapes = source.indices(category).filter((i) => !consumed.has(i));
    const points = shapes.map((i) => pairs(source, i));
    const found = clusters(points).map((list) => {
      const own = list.flatMap((k) => points[k] ?? []);
      return { first: shapes[list[0] ?? 0] ?? 0, own, hull: convexHull(own), start: own[0] ?? [0, 0] as const };
    }).map((c) => ({ ...c, box: rectangle(c.hull) })).sort((a, b) => (b.box ? b.box.w * b.box.d : 0) - (a.box ? a.box.w * a.box.d : 0));
    // Details drawn inside the outline of a machine belong to it.
    const boxes = new BoxIndex(found.map((c) => boxOf(c.hull)));
    const dropped = new Set<number>();
    found.forEach((c, i) => {
      // Larger ones come first in the list.
      if (boxes.at(c.start).some((k) => k < i && !dropped.has(k) && inside(found[k]?.hull ?? [], c.start))) dropped.add(i);
    });
    // What was dropped lies inside a kept one and shows there.
    const details = new Map<number, Point[]>();
    for (const i of dropped) {
      const c = found[i];
      const owner = c && boxes.at(c.start).find((k) => k < i && !dropped.has(k) && inside(found[k]?.hull ?? [], c.start));
      if (c && owner !== undefined) details.set(owner, [...details.get(owner) ?? [], ...c.own]);
    }
    for (const [index, { first, own, hull, box }] of found.entries()) {
      if (dropped.has(index)) continue;
      if (!box || hull.length < 3 || Math.min(box.w, box.d) < 0.05) continue;
      const path = sourcePath(flat, flat.shapePlacement[first] ?? -1, source.entity(first)?.handle ?? '');
      const definitionId = `loose:${path.join('/')}`;
      const [c, s] = [Math.cos(box.angle), Math.sin(box.angle)];
      readShape(definitionId, [...own, ...details.get(index) ?? []], box.w, box.d, ([x, y]) => [(x - box.centre[0]) * c + (y - box.centre[1]) * s, -(x - box.centre[0]) * s + (y - box.centre[1]) * c]);
      items.push({
        category, definitionId, centre: box.centre, rotationDeg: (box.angle * 180) / Math.PI, mirrored: false, widthM: box.w, depthM: box.d, sourceRef: path,
      });
    }
  }
  return { items, shapes: shapesOfDefinitions };
};
