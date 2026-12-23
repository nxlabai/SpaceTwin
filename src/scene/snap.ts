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

/**
 * Middle lines of the walls, on which the outline of a new room lies. Walls reach over each other at corners, so a line
 * ends where it meets the middle of another wall.
 */
export const wallLines = (plan: FloorPlan): Float32Array => {
  const walls = plan.walls.filter((w) => w.status !== 'rejected');
  return Float32Array.from(walls.flatMap((wall) => {
    const [a, b] = wall.axisM;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    let [from, to] = [0, length];
    for (const { axisM: [p, q], thicknessM } of walls) {
      const [vx, vy] = [q[0] - p[0], q[1] - p[1]];
      const across = ux * vy - uy * vx;
      const other = Math.hypot(vx, vy);
      if (Math.abs(across) < 0.1 * other) continue;
      const near = (wall.thicknessM.value + thicknessM.value) / 2 + 0.001;
      const along = ((p[0] - a[0]) * vy - (p[1] - a[1]) * vx) / across;
      const on = ((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) / across;
      if (on * other < -near || (on - 1) * other > near) continue;
      if (Math.abs(along) <= near) from = along;
      else if (Math.abs(along - length) <= near) to = along;
    }
    return [a[0] + ux * from, a[1] + uy * from, a[0] + ux * to, a[1] + uy * to];
  }));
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
 * With `gridM`, what no line holds comes to lie on a grid, so that sizes are round numbers.
 */
export const snap = (sets: readonly Float32Array[], p: Point, reachM: number, last?: Point, gridM: number | null = null): Snapped => {
  const [px, py] = p;
  const even = (v: number): number => (gridM === null ? v : Math.round(Math.round(v / gridM) * gridM * 1e6) / 1e6);
  let level: 'x' | 'y' | null = null;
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
      if (near.gap < lineGap) {
        [line, lineGap] = [near.at, near.gap];
        // Along a level or upright line there is room to come to the grid, but not past its ends.
        const [x, y] = [even(near.at[0]), even(near.at[1])];
        level = Math.abs(ay - by) < 1e-6 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) ? 'x' : Math.abs(ax - bx) < 1e-6 && y >= Math.min(ay, by) && y <= Math.max(ay, by) ? 'y' : null;
      }
    }
  }
  if (corner) return { at: corner, to: 'corner' };
  if (last) {
    const [dx, dy] = [Math.abs(px - last[0]), Math.abs(py - last[1])];
    const slope = Math.tan((STRAIGHT_DEG * Math.PI) / 180);
    if (dx + dy > reachM && dy <= dx * slope) return { at: [line && Math.abs(line[1] - last[1]) < 0.01 ? line[0] : even(px), last[1]], to: 'straight' };
    if (dx + dy > reachM && dx <= dy * slope) return { at: [last[0], line && Math.abs(line[0] - last[0]) < 0.01 ? line[1] : even(py)], to: 'straight' };
  }
  if (line) return { at: level === 'x' ? [even(line[0]), line[1]] : level === 'y' ? [line[0], even(line[1])] : line, to: 'line' };
  return { at: gridM === null ? p : [even(px), even(py)], to: 'free' };
};
