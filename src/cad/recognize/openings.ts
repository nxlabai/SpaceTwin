import type { Point } from '../../core/geometry.ts';
import type { Profile } from '../profile/profile.ts';
import { SegmentIndex, boxOf, distance, grow, segment } from './segments.ts';
import type { Segment } from './segments.ts';
import { across, along, place, thicknessOf } from './walls.ts';
import type { Axis, WallPiece } from './walls.ts';

/** Quarter circle that a hinged door draws. Either end can be the closed position. */
export interface Leaf {
  readonly hinge: Point;
  readonly ends: readonly Point[];
  readonly width: number;
  readonly shape: number;
}
export type OpeningKind = 'door' | 'window' | 'shutter';

/** Closed stretch of a wall. */
export interface Closing {
  readonly axis: Axis;
  readonly low: number;
  readonly high: number;
  readonly from: number;
  readonly to: number;
  /** Null for a drawing error that was closed. */
  readonly kind: OpeningKind | null;
  /** Wall pieces on both sides, where there are any in line with the opening. */
  readonly pieces: readonly number[];
  readonly leaves: readonly Leaf[];
  readonly shapes: readonly number[];
}

/** How far a leaf or window may lie beside the faces of its wall. */
const BESIDE_M = 0.15;

/** Range of a line inside the band between two offsets, or null when it stays outside. */
const inBand = (axis: Axis, s: Segment, low: number, high: number): [number, number] | null => {
  const [a, b]: [Point, Point] = [[s.x1, s.y1], [s.x2, s.y2]];
  const [ta, tb, oa, ob] = [along(axis, a), along(axis, b), across(axis, a), across(axis, b)];
  if (Math.max(oa, ob) < low || Math.min(oa, ob) > high) return null;
  const at = (offset: number) => ta + ((tb - ta) * (offset - oa)) / (ob - oa);
  const steep = Math.abs(ob - oa) > 1e-9;
  const ends = [oa, ob].map((o, i) => (steep && (o < low || o > high) ? at(o < low ? low : high) : (i === 0 ? ta : tb)));
  return [Math.min(...ends), Math.max(...ends)];
};

/** Distance from `t` in direction `sign` to the first barrier in a band, or null when nothing is within reach. */
const cast = (barriers: SegmentIndex, axis: Axis, [low, high]: readonly [number, number], t: number, sign: 1 | -1, back: number, reach: number): number | null => {
  const box = boxOf([place(axis, t - sign * back, low), place(axis, t - sign * back, high), place(axis, t + sign * reach, low), place(axis, t + sign * reach, high)]);
  let best: number | null = null;
  for (const i of barriers.near(grow(box, 0.001))) {
    const s = barriers.segments[i];
    const range = s && inBand(axis, s, low, high);
    if (!range) continue;
    const [near, far] = sign > 0 ? [range[0] - t, range[1] - t] : [t - range[1], t - range[0]];
    if (far < -back || near > reach) continue;
    const hit = Math.max(near, -back);
    if (hit >= -back && (best === null || hit < best)) best = hit;
  }
  return best;
};

/** Longest stretch of [from, to] that no interval covers. */
const uncovered = (from: number, to: number, intervals: readonly (readonly [number, number])[]): number => {
  let [at, worst] = [from, 0];
  for (const [a, b] of [...intervals].sort((p, q) => p[0] - q[0])) {
    if (b <= from || a >= to) continue;
    worst = Math.max(worst, a - at);
    at = Math.max(at, b);
  }
  return Math.max(worst, to - at);
};

export interface OpeningSources {
  readonly pieces: readonly WallPiece[];
  /** Wall and column lines. */
  readonly solid: SegmentIndex;
  /** Wall, column, window and shutter lines. */
  readonly barriers: SegmentIndex;
  readonly leaves: readonly Leaf[];
  readonly lines: Readonly<Record<OpeningKind, SegmentIndex>>;
}

/** Finds where walls are interrupted and what stands in the gap. Returns the leaves that fit nowhere as `unplaced`. */
export const findOpenings = (sources: OpeningSources, limits: Profile['limitsM']): { closings: Closing[]; unplaced: Leaf[] } => {
  const { pieces, solid, barriers, leaves, lines } = sources;
  const [narrowest, widest] = limits.openingWidth;
  const closings: Closing[] = [];
  const used = new Set<Leaf>();

  const byAxis = new Map<Axis, number[]>();
  pieces.forEach((p, i) => byAxis.set(p.axis, [...byAxis.get(p.axis) ?? [], i]));

  const gaps: { piece: number; other: number | null; from: number; to: number }[] = [];
  const known = new Set<string>();
  pieces.forEach((p, i) => {
    const middle = (p.low + p.high) / 2;
    const band = thicknessOf(p) > 0.01 ? [p.low + 0.004, p.high - 0.004] as const : [middle - 0.004, middle + 0.004] as const;
    for (const sign of [1, -1] as const) {
      const end = sign > 0 ? p.to : p.from;
      // Start just beyond the line that closes the end of the wall.
      const ahead0 = cast(solid, p.axis, band, end + sign * 0.002, sign, 0, widest);
      let reach = ahead0 === null ? null : ahead0 + 0.002;
      let other: number | null = null;
      for (const k of byAxis.get(p.axis) ?? []) {
        const q = pieces[k];
        if (!q || k === i) continue;
        const ahead = sign > 0 ? q.from - p.to : p.from - q.to;
        const shared = Math.min(p.high, q.high) - Math.max(p.low, q.low);
        if (ahead < -0.001 || ahead > (reach ?? widest) + 0.01 || shared < Math.min(thicknessOf(p), thicknessOf(q)) / 2 - 0.005) continue;
        reach = Math.max(0, ahead);
        other = k;
      }
      if (reach === null || reach < 0.003) continue;
      const [from, to] = sign > 0 ? [end, end + reach] : [end - reach, end];
      const key = other === null ? `${String(i)} ${String(sign)}` : `${String(Math.min(i, other))} ${String(Math.max(i, other))}`;
      if (!known.has(key)) gaps.push({ piece: i, other, from, to });
      known.add(key);
    }
  });

  // Narrow gaps first: a leaf belongs to the opening that fits it best.
  for (const gap of gaps.sort((a, b) => (a.to - a.from) - (b.to - b.from))) {
    const p = pieces[gap.piece];
    if (!p) continue;
    const { axis } = p;
    const width = gap.to - gap.from;
    const inside = (q: Point) => {
      const [t, o] = [along(axis, q), across(axis, q)];
      return t > gap.from - BESIDE_M && t < gap.to + BESIDE_M && o > p.low - BESIDE_M && o < p.high + BESIDE_M;
    };
    const covered: [number, number][] = [];
    const shapes: number[] = [];
    const found = width < narrowest ? [] : leaves.filter((leaf) => {
      const closed = used.has(leaf) || !inside(leaf.hinge) ? undefined : leaf.ends.find((e) => inside(e) && Math.abs(along(axis, e) - along(axis, leaf.hinge)) > 0.8 * leaf.width);
      if (closed) covered.push([Math.min(along(axis, closed), along(axis, leaf.hinge)), Math.max(along(axis, closed), along(axis, leaf.hinge))]);
      return closed !== undefined;
    });
    const seen: Partial<Record<OpeningKind, boolean>> = found.length > 0 ? { door: true } : {};
    if (width >= narrowest) {
      const box = grow(boxOf([place(axis, gap.from, p.low), place(axis, gap.to, p.high), place(axis, gap.from, p.high), place(axis, gap.to, p.low)]), BESIDE_M);
      for (const kind of ['window', 'shutter', 'door'] as const) {
        for (const k of lines[kind].near(box)) {
          const s = lines[kind].segments[k];
          const range = s && inBand(axis, s, p.low - BESIDE_M / 2, p.high + BESIDE_M / 2);
          if (!s || !range || range[1] - range[0] < 0.1 || range[1] < gap.from || range[0] > gap.to) continue;
          if (Math.abs(across(axis, [s.x2, s.y2]) - across(axis, [s.x1, s.y1])) > 0.1 * (range[1] - range[0])) continue;
          covered.push(range);
          shapes.push(s.shape);
          seen[kind] = true;
        }
      }
    }
    const kind = seen.door ? 'door' : seen.shutter ? 'shutter' : seen.window ? 'window' : null;
    const closed = kind !== null && uncovered(gap.from, gap.to, covered) <= limits.doorFrame;
    if (!closed && width > limits.snap) continue;
    if (closed) for (const leaf of found) used.add(leaf);
    closings.push({
      axis, low: p.low, high: p.high, from: gap.from, to: gap.to, kind: closed ? kind : null,
      pieces: gap.other === null ? [gap.piece] : [gap.piece, gap.other], leaves: closed ? found : [], shapes: closed ? [...found.map((l) => l.shape), ...shapes] : [],
    });
  }

  // Doors that no wall end leads to, such as one that fills a corridor from wall to wall.
  const rest = leaves.filter((leaf) => !used.has(leaf));
  const centres = new SegmentIndex(pieces.map((p) => segment(place(p.axis, p.from, (p.low + p.high) / 2), place(p.axis, p.to, (p.low + p.high) / 2))));
  const around = (q: Point) => centres.near(grow([q[0], q[1], q[0], q[1]], limits.wallThickness[1]));
  const middleOffset = (p: WallPiece | undefined, q: Point) => (p ? Math.abs(across(p.axis, q) - (p.low + p.high) / 2) : Infinity);
  /** The unbroken wall that a line lies in. Some drawings run the lines of the wall through the door. */
  const wallAt = (a: Point, b: Point): number | null => around(a).filter((k) => {
    const p = pieces[k];
    return p && [a, b].every((q) => {
      const [t, o] = [along(p.axis, q), across(p.axis, q)];
      return t > p.from - 0.05 && t < p.to + 0.05 && o > p.low - BESIDE_M / 2 && o < p.high + BESIDE_M / 2;
    });
  }).sort((i, k) => middleOffset(pieces[i], a) - middleOffset(pieces[k], a))[0] ?? null;
  /** Drawings show the leaf where it stands open. The other end of its arc is the closed position. */
  const standsOpen = (a: Point, b: Point): boolean => {
    const width = distance(a, b);
    const axis: Axis = { ux: (b[0] - a[0]) / width, uy: (b[1] - a[1]) / width };
    const [t, o] = [along(axis, a), across(axis, a)];
    return lines.door.near(grow(boxOf([a, b]), 0.06)).some((k) => {
      const s = lines.door.segments[k];
      const range = s && inBand(axis, s, o - 0.06, o + 0.06);
      return range ? Math.min(range[1], t + width) - Math.max(range[0], t) > 0.7 * width : false;
    });
  };
  interface Fit {
    readonly hinge: Point; readonly end: Point; readonly before: number; readonly after: number; readonly wall: number | null; readonly leaves: readonly Leaf[];
    readonly open: boolean;
  }
  const reach = (from: Point, to: Point): number | null => {
    const width = distance(from, to);
    const axis: Axis = { ux: (to[0] - from[0]) / width, uy: (to[1] - from[1]) / width };
    const o = across(axis, to);
    return cast(barriers, axis, [o - 0.05, o + 0.05], along(axis, to), 1, 0.05, limits.doorFrame);
  };
  const fit = (hinge: Point, end: Point, own: readonly Leaf[]): Fit[] => {
    const wall = wallAt(hinge, end);
    const open = own.length === 1 && standsOpen(hinge, end);
    if (wall !== null) return [{ hinge, end, before: 0, after: 0, wall, leaves: own, open }];
    const [before, after] = [reach(end, hinge), reach(hinge, end)];
    return before === null || after === null ? [] : [{ hinge, end, before, after, wall, leaves: own, open }];
  };
  const fits = rest.flatMap((leaf) => leaf.ends.flatMap((end) => [
    ...fit(leaf.hinge, end, [leaf]),
    ...rest.filter((other) => other !== leaf && other.ends.some((e) => distance(e, end) < BESIDE_M) && Math.abs(distance(leaf.hinge, other.hinge) - leaf.width - other.width) < BESIDE_M)
      .flatMap((other) => fit(leaf.hinge, other.hinge, [leaf, other])),
  ]));
  for (const f of fits.sort((a, b) => b.leaves.length - a.leaves.length || Number(a.open) - Number(b.open) || (a.before + a.after) - (b.before + b.after))) {
    if (f.leaves.some((l) => used.has(l))) continue;
    for (const l of f.leaves) used.add(l);
    const shapes = f.leaves.map((l) => l.shape);
    const wall = f.wall === null ? undefined : pieces[f.wall];
    if (wall && f.wall !== null) {
      const ends = [along(wall.axis, f.hinge), along(wall.axis, f.end)];
      closings.push({ axis: wall.axis, low: wall.low, high: wall.high, from: Math.min(...ends), to: Math.max(...ends), kind: 'door', pieces: [f.wall], leaves: f.leaves, shapes });
      continue;
    }
    const width = distance(f.hinge, f.end);
    const axis: Axis = { ux: (f.end[0] - f.hinge[0]) / width, uy: (f.end[1] - f.hinge[1]) / width };
    const offset = across(axis, f.hinge);
    closings.push({ axis, low: offset, high: offset, from: along(axis, f.hinge) - f.before, to: along(axis, f.end) + f.after, kind: 'door', pieces: [], leaves: f.leaves, shapes });
  }

  // Windows and shutters drawn over the lines of an unbroken wall.
  const taken = new Map<number, Closing[]>();
  for (const c of closings) for (const k of c.pieces) taken.set(k, [...taken.get(k) ?? [], c]);
  pieces.forEach((p, i) => {
    for (const kind of ['window', 'shutter'] as const) {
      const box = boxOf([place(p.axis, p.from, p.low), place(p.axis, p.to, p.high), place(p.axis, p.from, p.high), place(p.axis, p.to, p.low)]);
      const drawn = lines[kind].near(box).flatMap((k): { from: number; to: number; shape: number }[] => {
        const s = lines[kind].segments[k];
        if (!s) return [];
        const [os, oe] = [across(p.axis, [s.x1, s.y1]), across(p.axis, [s.x2, s.y2])];
        const [from, to] = [along(p.axis, [s.x1, s.y1]), along(p.axis, [s.x2, s.y2])].sort((u, v) => u - v) as [number, number];
        const within = Math.min(os, oe) > p.low - 0.01 && Math.max(os, oe) < p.high + 0.01 && Math.abs(oe - os) < 0.1 * (to - from);
        return within && to - from > 0.1 && from > p.from - 0.05 && to < p.to + 0.05 ? [{ from, to, shape: s.shape }] : [];
      }).sort((u, v) => u.from - v.from);
      const joined: { from: number; to: number; shape: number }[] = [];
      for (const d of drawn) {
        const last = joined[joined.length - 1];
        if (last && d.from - last.to < limits.snap) last.to = Math.max(last.to, d.to);
        else joined.push({ ...d });
      }
      for (const { from, to, shape } of joined) {
        if (to - from < narrowest || (taken.get(i) ?? []).some((c) => c.axis === p.axis && c.from < to - 0.01 && c.to > from + 0.01)) continue;
        closings.push({ axis: p.axis, low: p.low, high: p.high, from, to, kind, pieces: [i], leaves: [], shapes: [shape] });
      }
    }
  });
  return { closings, unplaced: leaves.filter((leaf) => !used.has(leaf)) };
};
