import type { Point } from '../core/geometry.ts';
import type { FloorPlan } from '../core/schema/index.ts';
import { nearestOnLine } from './pick.ts';

/** Lines to draw on, as x1 y1 x2 y2 for each: outlines, walls and openings of the plan. */
export const planLines = (plan: FloorPlan): Float32Array => {
  const out: number[] = [];
  const add = (line: readonly Point[], closed = false) => {
    line.forEach((a, i) => {
      const b = line[i + 1] ?? (closed ? line[0] : undefined);
      if (b) out.push(a[0], a[1], b[0], b[1]);
    });
  };
  for (const s of plan.spaces) if (s.status !== 'rejected') for (const ring of [s.outlineM, ...s.holesM ?? []]) add(ring, true);
  for (const w of plan.walls) if (w.status !== 'rejected') add(w.axisM);
  for (const c of plan.columns) if (c.status !== 'rejected') add(c.outlineM, true);
  for (const o of plan.openings) if (o.status !== 'rejected') add(o.spanM);
  return Float32Array.from(out);
};

export interface Snapped {
  readonly at: Point;
  readonly to: 'corner' | 'straight' | 'line' | 'free';
}

/** Turns from a level or upright line that count as meant to be one, in degrees. */
const STRAIGHT_DEG = 4;

/**
 * Takes a pointer position to where the user most likely means: a corner within reach, straight on from the last
 * point, or a line within reach. The lines can be a whole drawing, so this makes one pass without allocating.
 */
export const snap = (sets: readonly Float32Array[], p: Point, reachM: number, last?: Point): Snapped => {
  const [px, py] = p;
  let [corner, cornerGap]: [Point | null, number] = [null, reachM];
  let [line, lineGap]: [Point | null, number] = [null, reachM];
  for (const lines of sets) {
    for (let i = 0; i + 3 < lines.length; i += 4) {
      const [ax, ay, bx, by] = [lines[i] ?? 0, lines[i + 1] ?? 0, lines[i + 2] ?? 0, lines[i + 3] ?? 0];
      if (Math.max(ax, bx) < px - reachM || Math.min(ax, bx) > px + reachM || Math.max(ay, by) < py - reachM || Math.min(ay, by) > py + reachM) continue;
      const [ga, gb] = [Math.hypot(ax - px, ay - py), Math.hypot(bx - px, by - py)];
      if (ga < cornerGap) [corner, cornerGap] = [[ax, ay], ga];
      if (gb < cornerGap) [corner, cornerGap] = [[bx, by], gb];
      const near = nearestOnLine([ax, ay], [bx, by], p);
      if (near.gap < lineGap) [line, lineGap] = [near.at, near.gap];
    }
  }
  if (corner) return { at: corner, to: 'corner' };
  if (last) {
    const [dx, dy] = [Math.abs(px - last[0]), Math.abs(py - last[1])];
    const slope = Math.tan((STRAIGHT_DEG * Math.PI) / 180);
    if (dx + dy > reachM && dy <= dx * slope) return { at: [line && Math.abs(line[1] - last[1]) < 0.01 ? line[0] : px, last[1]], to: 'straight' };
    if (dx + dy > reachM && dx <= dy * slope) return { at: [last[0], line && Math.abs(line[0] - last[0]) < 0.01 ? line[1] : py], to: 'straight' };
  }
  return line ? { at: line, to: 'line' } : { at: p, to: 'free' };
};
