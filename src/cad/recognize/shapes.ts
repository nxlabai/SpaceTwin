import type { Point } from '../../core/geometry.ts';
import { outlineIssues } from '../../core/outline.ts';
import type { ItemShape } from '../../core/schema/index.ts';
import { Grid } from './grid.ts';
import type { Regions } from './grid.ts';
import { boxOf, convexHull, distance, distanceTo, segment, tidy } from './segments.ts';

/** Raster step: fine for a chair, coarse for a production line. */
const CELL_M = [0.01, 0.03] as const;
const CELLS_ACROSS = 400;
/** Smaller areas are screws and hinges. */
const MIN_CELL_M2 = 0.0025;
const MIN_BODY_M2 = 0.01;
/** A drawing that encloses less than this share of its rectangle has open corners. */
const MIN_CLOSED = 0.3;
const MAX_BODIES = 60;
const MAX_CELLS = 24;

/** Corners of a closed outline that stay within `tolerance` of it (Douglas-Peucker). */
const simplify = (loop: readonly Point[], tolerance: number): Point[] => {
  const [first] = loop;
  if (!first) return [];
  const far = loop.reduce((best, p, i) => (distance(p, first) > distance(loop[best] ?? first, first) ? i : best), 0);
  const chain = (from: number, to: number): Point[] => {
    const [a, b] = [loop[from] ?? first, loop[to % loop.length] ?? first];
    const line = segment(a, b);
    let [worst, gap] = [-1, tolerance];
    for (let i = from + 1; i < to; i += 1) {
      const d = distanceTo(line, loop[i] ?? a);
      if (d > gap) [worst, gap] = [i, d];
    }
    return worst < 0 ? [a] : [...chain(from, worst), ...chain(worst, to)];
  };
  return tidy([...chain(0, far), ...chain(far, loop.length)]);
};

/** Outer outline of a region of the raster, or null when nothing with an area is left of it. */
const outlineOf = (regions: Regions, label: number): Point[] | null => {
  const { cell, x0, y0 } = regions.grid;
  const loop = regions.contours(label).reduce<Point[]>((a, b) => (b.length > a.length ? b : a), []).map(([x, y]): Point => [x0 + x * cell, y0 + y * cell]);
  // Slanted lines leave steps of a little more than one cell.
  const fine = simplify(loop, 1.5 * cell);
  const outline = fine.length >= 3 && outlineIssues(fine).length === 0 ? fine : convexHull(loop);
  return outline.length >= 3 && outlineIssues(outline).length === 0 ? outline : null;
};

const round = ([x, y]: Point): [number, number] => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];

/**
 * Reads the bodies of an item from its lines: what is not reachable from outside is part of it, and lines inside divide
 * it into cells. `points` holds the ends of the lines in pairs, around the middle of the item.
 */
export const drawnBodies = (points: readonly Point[], widthM: number, depthM: number): ItemShape['bodies'] => {
  const cell = Math.min(CELL_M[1], Math.max(CELL_M[0], Math.max(widthM, depthM) / CELLS_ACROSS));
  const [x, y] = [widthM / 2 + 4 * cell, depthM / 2 + 4 * cell];
  const read = (closing: readonly Point[]): ItemShape['bodies'] | null => {
    const grid = new Grid([-x, -y, x, y], cell);
    for (let i = 0; i + 1 < points.length; i += 2) {
      const [a, b] = [points[i] ?? [0, 0], points[i + 1] ?? [0, 0]];
      for (const [dx, dy] of closing) grid.line([a[0] + dx * cell, a[1] + dy * cell], [b[0] + dx * cell, b[1] + dy * cell]);
    }
    const lines = grid.regions();
    const solid = new Grid([-x, -y, x, y], cell);
    for (const label of lines.outside) for (const { row, from, to } of lines.runs(label)) solid.block(row, from, to - 1);
    const bodies = solid.regions();
    const cells = new Map<number, { outline: Point[]; areaM2: number }[]>();
    let enclosed = 0;
    for (let label = 0; label < lines.count; label += 1) {
      const areaM2 = lines.areaM2(label);
      if (lines.outside.has(label) || areaM2 < MIN_CELL_M2) continue;
      const [run] = lines.runs(label);
      const body = run && bodies.at([lines.grid.x0 + (run.from + 0.5) * cell, lines.grid.y0 + (run.row + 0.5) * cell]);
      const outline = outlineOf(lines, label);
      if (body === undefined || body === null || !outline) continue;
      enclosed += areaM2;
      cells.set(body, [...cells.get(body) ?? [], { outline, areaM2 }]);
    }
    if (enclosed < MIN_CLOSED * widthM * depthM && closing.length === 1) return null;
    const found = [...cells].map(([label, list]) => ({ label, list, areaM2: bodies.areaM2(label) })).filter((b) => b.areaM2 >= MIN_BODY_M2).sort((a, b) => b.areaM2 - a.areaM2).slice(0, MAX_BODIES);
    return found.flatMap(({ label, list }) => {
      const outline = outlineOf(bodies, label);
      return outline ? [{ outlineM: outline.map(round), cellsM: list.sort((a, b) => b.areaM2 - a.areaM2).slice(0, MAX_CELLS).map((c) => c.outline.map(round)) }] : [];
    });
  };
  const exact = read([[0, 0]]);
  if (exact && exact.length > 0) return exact;
  // Corners that do not quite meet are closed by thicker lines.
  const closed = read([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) ?? [];
  const covered = closed.length > 0 ? boxOf(closed.flatMap((b) => b.outlineM)) : [0, 0, 0, 0] as const;
  if ((covered[2] - covered[0]) * (covered[3] - covered[1]) >= MIN_CLOSED * widthM * depthM) return closed;
  const hull = convexHull(points).map(round);
  return hull.length >= 3 && outlineIssues(hull).length === 0 ? [{ outlineM: hull, cellsM: [] }] : [];
};
