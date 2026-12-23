import type { Stretch } from '../drawing.ts';
import { applyPoint, cross } from '../matrix.ts';
import type { Matrix, Vec3 } from '../matrix.ts';
import { BadRecord } from './record.ts';

const TAU = 2 * Math.PI;
export const radians = (degrees: number): number => (degrees * Math.PI) / 180;

const direction = (axes: Matrix, x: number, y: number): Vec3 => [
  axes[0] * x + axes[1] * y, axes[4] * x + axes[5] * y, axes[8] * x + axes[9] * y,
];

export const line = (a: Vec3, b: Vec3): Stretch => [...a, ...b];

/** Arc from the angle `from` to `to` in radians. A smaller `to` runs clockwise. */
export const arc = (axes: Matrix, centre: Vec3, radius: number, from: number, to: number): Stretch => [
  ...applyPoint(axes, centre), ...direction(axes, radius, 0), ...direction(axes, 0, radius), from, to,
];

export const ellipse = (centre: Vec3, major: Vec3, minor: Vec3, from: number, to: number): Stretch => [...centre, ...major, ...minor, from, to];

/** End angle of a counterclockwise arc. Equal angles mean a full turn. */
export const endAfter = (from: number, to: number): number => {
  const sweep = to - from;
  if (sweep > 0 && sweep <= TAU * (1 + 1e-9)) return to;
  const turn = ((sweep % TAU) + TAU) % TAU;
  return from + (turn < 1e-9 ? TAU : turn);
};

/** Outline through points of an object coordinate system. A bulge is tan(sweep / 4) of the stretch that starts there. */
export const outline = (points: readonly Vec3[], bulges: readonly number[], closed: boolean, axes: Matrix): Stretch[] => {
  const out: Stretch[] = [];
  points.forEach((p, i) => {
    const q = points[i + 1] ?? (closed ? points[0] : undefined);
    if (!q || (p[0] === q[0] && p[1] === q[1] && p[2] === q[2])) return;
    const bulge = bulges[i] ?? 0;
    if (Math.abs(bulge) < 1e-9) {
      out.push(line(applyPoint(axes, p), applyPoint(axes, q)));
      return;
    }
    const k = (1 - bulge * bulge) / (4 * bulge);
    const centre: Vec3 = [(p[0] + q[0]) / 2 - (q[1] - p[1]) * k, (p[1] + q[1]) / 2 + (q[0] - p[0]) * k, p[2]];
    const from = Math.atan2(p[1] - centre[1], p[0] - centre[0]);
    out.push(arc(axes, centre, Math.hypot(p[0] - centre[0], p[1] - centre[1]), from, from + 4 * Math.atan(bulge)));
  });
  return out;
};

/** Largest distance between a spline and its polyline, as a share of the spline's size. */
export const SPLINE_TOLERANCE = 1e-3;
const MAX_HALVINGS = 8;

/** Points along a B-spline, close enough that straight stretches between them stay within the tolerance. */
export const splinePoints = (degree: number, knots: readonly number[], control: readonly Vec3[], weights: readonly number[]): Vec3[] => {
  const n = control.length;
  if (!Number.isInteger(degree) || degree < 1 || degree > 15 || n <= degree || knots.length !== n + degree + 1) throw new BadRecord('spline is inconsistent');
  const knot = (i: number) => knots[i] ?? 0;

  const evaluate = (t: number, span: number): Vec3 => {
    // De Boor's algorithm in homogeneous coordinates.
    const d = Array.from({ length: degree + 1 }, (_, j) => {
      const i = span - degree + j;
      const [x, y, z] = control[i] ?? [0, 0, 0];
      const w = weights[i] ?? 1;
      return [x * w, y * w, z * w, w];
    });
    for (let r = 1; r <= degree; r += 1) {
      for (let j = degree; j >= r; j -= 1) {
        const i = span - degree + j;
        const width = knot(i + degree - r + 1) - knot(i);
        const a = width === 0 ? 0 : (t - knot(i)) / width;
        const [low, high] = [d[j - 1] ?? [], d[j] ?? []];
        d[j] = high.map((v, k) => (1 - a) * (low[k] ?? 0) + a * v);
      }
    }
    const [x = 0, y = 0, z = 0, w = 1] = d[degree] ?? [];
    return [x / w, y / w, z / w];
  };

  const spread = (axis: 0 | 1 | 2) => {
    let [low, high] = [Infinity, -Infinity];
    for (const p of control) [low, high] = [Math.min(low, p[axis]), Math.max(high, p[axis])];
    return high - low;
  };
  // Half of the promise, because the control points spread wider than the curve and only three points are checked.
  const tolerance = (SPLINE_TOLERANCE / 2) * Math.hypot(spread(0), spread(1), spread(2));
  const out: Vec3[] = [];
  const refine = (span: number, t0: number, p0: Vec3, t1: number, p1: Vec3, halvings: number): void => {
    const t = (t0 + t1) / 2;
    const p = evaluate(t, span);
    const chord: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const length = Math.hypot(...chord);
    const offChord = (q: Vec3) => {
      const v: Vec3 = [q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]];
      return length === 0 ? Math.hypot(...v) : Math.hypot(...cross(v, chord)) / length;
    };
    const close = halvings >= MAX_HALVINGS || Math.max(
      offChord(p), offChord(evaluate((3 * t0 + t1) / 4, span)), offChord(evaluate((t0 + 3 * t1) / 4, span)),
    ) <= tolerance;
    if (close) {
      out.push(p1);
    } else {
      refine(span, t0, p0, t, p, halvings + 1);
      refine(span, t, p, t1, p1, halvings + 1);
    }
  };
  for (let span = degree; span < n; span += 1) {
    const [t0, t1] = [knot(span), knot(span + 1)];
    if (t1 < t0) throw new BadRecord('spline knots decrease');
    if (t1 === t0) continue;
    const p0 = evaluate(t0, span);
    if (out.length === 0) out.push(p0);
    refine(span, t0, p0, t1, evaluate(t1, span), degree === 1 ? MAX_HALVINGS : 0);
  }
  return out;
};
