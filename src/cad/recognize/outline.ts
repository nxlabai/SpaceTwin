import { perimeterM, polygonAreaM2 } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import { outlineIssues } from '../../core/schema/common.ts';
import type { Grid } from './grid.ts';
import { distance, distanceTo, grow, lengthOf } from './segments.ts';
import type { Segment, SegmentIndex } from './segments.ts';

interface Run {
  /** The drawn line this part of the outline follows, or null where none is near. */
  line: Segment | null;
  /** First and last contour edge, counted without wrapping. */
  from: number;
  to: number;
}

const offLine = (s: Segment, [x, y]: Point): number => Math.abs((x - s.x1) * (s.y2 - s.y1) - (y - s.y1) * (s.x2 - s.x1)) / (lengthOf(s) || 1);
const sameLine = (a: Segment | null, b: Segment | null): boolean => {
  if (!a || !b || a === b) return a === b;
  const [long, short] = lengthOf(a) >= lengthOf(b) ? [a, b] : [b, a];
  return offLine(long, [short.x1, short.y1]) < 0.0005 && offLine(long, [short.x2, short.y2]) < 0.0005;
};
const foot = (s: Segment, [x, y]: Point): Point => {
  const [dx, dy] = [s.x2 - s.x1, s.y2 - s.y1];
  const t = ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy || 1);
  return [s.x1 + t * dx, s.y1 + t * dy];
};
const crossing = (a: Segment, b: Segment): { readonly at: Point; readonly sine: number } | null => {
  const [ax, ay, bx, by] = [a.x2 - a.x1, a.y2 - a.y1, b.x2 - b.x1, b.y2 - b.y1];
  const cross = ax * by - ay * bx;
  const sine = Math.abs(cross) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
  if (sine < 0.02) return null;
  const t = ((b.x1 - a.x1) * by - (b.y1 - a.y1) * bx) / cross;
  return { at: [a.x1 + t * ax, a.y1 + t * ay], sine };
};

/** Drops repeated corners, corners on a straight line and lines that run out and back. */
const tidy = (points: readonly Point[]): Point[] => {
  let list = [...points];
  for (let before = -1; before !== list.length && list.length > 2;) {
    before = list.length;
    list = list.filter((p, i) => distance(p, list[(i + 1) % list.length] ?? p) > 0.0002);
    for (let i = 0; i < list.length && list.length > 3;) {
      const [a, b, c] = [list[(i + list.length - 1) % list.length], list[i], list[(i + 1) % list.length]];
      const base = a && c && distance(a, c) > 0.0002 ? offLine({ x1: a[0], y1: a[1], x2: c[0], y2: c[1], shape: -1 }, b ?? a) : 0;
      if (base < 0.0002) list.splice(i, 1);
      else i += 1;
    }
  }
  return list;
};

/**
 * Moves a raster outline onto the drawn lines beside it, so that areas are exact and not in steps of a cell.
 * Returns null when no valid outline comes out.
 */
const snap = (contour: readonly Point[], grid: Grid, lines: SegmentIndex): Point[] | null => {
  const { cell } = grid;
  const world = ([x, y]: Point): Point => [grid.x0 + x * cell, grid.y0 + y * cell];
  const n = contour.length;
  const corner = (i: number): Point => world(contour[i % n] ?? [0, 0]);

  let previous: Segment | null = null;
  const nearest = (i: number): Segment | null => {
    const [a, b] = [corner(i), corner(i + 1)];
    const p: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let [best, score]: [Segment | null, number] = [null, 1.6 * cell];
    for (const k of lines.near(grow([p[0], p[1], p[0], p[1]], 1.6 * cell))) {
      const s = lines.segments[k];
      if (!s) continue;
      const length = lengthOf(s);
      const parallel = length > 0 ? Math.abs((s.x2 - s.x1) * (b[0] - a[0]) + (s.y2 - s.y1) * (b[1] - a[1])) / (length * cell) : 0;
      // Of two lines at the same distance, take the one we follow already, then the one in our direction.
      const value = distanceTo(s, p) + (1 - parallel) * 0.3 * cell - (sameLine(s, previous) ? 0.05 * cell : 0);
      if (value < score) [best, score] = [s, value];
    }
    previous = best;
    return best;
  };

  let runs: Run[] = [];
  const add = (list: Run[], run: Run) => {
    const last = list[list.length - 1];
    if (last && sameLine(last.line, run.line)) {
      last.to = run.to;
      if (last.line && run.line && lengthOf(run.line) > lengthOf(last.line)) last.line = run.line;
    } else {
      list.push({ ...run });
    }
  };
  for (let i = 0; i < n; i += 1) add(runs, { line: nearest(i), from: i, to: i });
  const wrap = () => {
    const [first, last] = [runs[0], runs[runs.length - 1]];
    if (runs.length < 2 || !first || !last || !sameLine(first.line, last.line)) return;
    first.from = last.from - n;
    runs.pop();
  };
  wrap();
  // One cell beside a longer run is an effect of the raster at a corner.
  const kept = runs.filter((r) => r.to > r.from);
  if (kept.length >= 3) {
    runs = [];
    for (const r of kept) add(runs, r);
    wrap();
  }

  const points: Point[] = [];
  runs.forEach((run, i) => {
    const next = runs[(i + 1) % runs.length] ?? run;
    if (!run.line) for (let k = run.from; k <= run.to; k += 1) points.push(corner(k + n));
    const at = corner(next.from + n);
    const cross = run.line && next.line ? crossing(run.line, next.line) : null;
    if (cross && distance(cross.at, at) <= Math.min(0.3, (3 * cell) / cross.sine)) {
      points.push(cross.at);
      return;
    }
    if (run.line) points.push(foot(run.line, at));
    if (next.line) points.push(foot(next.line, at));
  });
  const result = tidy(points);
  if (result.length < 3) return null;
  const [raster, perimeter] = [polygonAreaM2(contour) * cell * cell, perimeterM(contour) * cell];
  return Math.abs(polygonAreaM2(result) - raster) <= 1.6 * cell * perimeter + cell * cell ? result : null;
};

export interface Outline {
  readonly outline: readonly Point[];
  readonly holes: readonly (readonly Point[])[];
  /** False when a part could not be moved onto drawn lines and is as coarse as the raster. */
  readonly exact: boolean;
}

/** Outline and holes of a region from its raster contours. Holes smaller than `minHoleM2` are specks. */
export const outlineOf = (contours: readonly (readonly Point[])[], grid: Grid, lines: SegmentIndex, minHoleM2: number): Outline | null => {
  const coarse = (contour: readonly Point[]) => tidy(contour.map(([x, y]): Point => [grid.x0 + x * grid.cell, grid.y0 + y * grid.cell]));
  const largest = contours.reduce((a, b) => (polygonAreaM2(b) > polygonAreaM2(a) ? b : a), contours[0] ?? []);
  if (largest.length < 4) return null;
  const inner = contours.filter((c) => c !== largest && polygonAreaM2(c) * grid.cell ** 2 >= minHoleM2);
  const [outline, holes] = [snap(largest, grid, lines), inner.map((c) => snap(c, grid, lines))];
  const complete = holes.flatMap((h) => (h ? [h] : []));
  if (outline && complete.length === holes.length && outlineIssues(outline, complete).length === 0) return { outline, holes: complete, exact: true };
  const rough = { outline: coarse(largest), holes: inner.map(coarse), exact: false };
  return outlineIssues(rough.outline, rough.holes).length === 0 ? rough : { ...rough, holes: [] };
};
