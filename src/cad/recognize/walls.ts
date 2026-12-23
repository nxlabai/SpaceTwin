import type { Point } from '../../core/geometry.ts';
import type { Profile } from '../profile/profile.ts';
import { SegmentIndex, grow, lengthOf, segment } from './segments.ts';
import type { Segment } from './segments.ts';

/** Direction shared by parallel walls. Along = distance in the direction, across = distance to its left. */
export interface Axis {
  readonly ux: number;
  readonly uy: number;
}
export const along = (axis: Axis, [x, y]: Point): number => x * axis.ux + y * axis.uy;
export const across = (axis: Axis, [x, y]: Point): number => y * axis.ux - x * axis.uy;
export const place = (axis: Axis, t: number, offset: number): Point => [t * axis.ux - offset * axis.uy, t * axis.uy + offset * axis.ux];

/** Stretch of wall with constant thickness between the outermost of its parallel lines. */
export interface WallPiece {
  readonly axis: Axis;
  /** Offsets of the two faces. Equal when only one line is drawn. */
  readonly low: number;
  readonly high: number;
  readonly from: number;
  readonly to: number;
  /** Shapes that draw the two faces. */
  readonly shapes: readonly [number, number];
}
export const thicknessOf = (p: WallPiece): number => p.high - p.low;
export const cornersOf = (p: Pick<WallPiece, 'axis' | 'low' | 'high'>, from: number, to: number): Point[] =>
  [place(p.axis, from, p.low), place(p.axis, to, p.low), place(p.axis, to, p.high), place(p.axis, from, p.high)];

const PARALLEL = (0.3 * Math.PI) / 180;
/** Lines closer than this are one line. */
const SAME_M = 0.001;
/** Faces that step by less than this belong to one wall. */
const STEP_M = 0.005;
/** Lines trimmed where walls meet lie at most this far inside the face, such as the thickness of a board. */
const JUNCTION_M = 0.03;
const TOUCH_M = 0.01;

interface Track {
  readonly offset: number;
  readonly from: number;
  readonly to: number;
  readonly shape: number;
}

const directions = (segments: readonly Segment[]): Segment[][] => {
  const angle = (s: Segment) => {
    const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
    const turned = a < 0 ? a + Math.PI : a;
    return turned > Math.PI - PARALLEL / 2 ? turned - Math.PI : turned;
  };
  const sorted = segments.filter((s) => lengthOf(s) > SAME_M).map((s) => ({ s, a: angle(s) })).sort((p, q) => p.a - q.a);
  const groups: Segment[][] = [];
  let first = -Infinity;
  for (const { s, a } of sorted) {
    if (a - first > PARALLEL) {
      groups.push([]);
      first = a;
    }
    groups[groups.length - 1]?.push(s);
  }
  return groups;
};

/** Pairs parallel lines into walls. Sweeps along each direction and groups the lines that lie side by side at every place. */
export const findWalls = (segments: readonly Segment[], limits: Profile['limitsM']): WallPiece[] => {
  const [thinnest, thickest] = limits.wallThickness;
  return directions(segments).flatMap((group) => {
    const longest = group.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a));
    const flip = longest.x2 - longest.x1 < -1e-9 || (Math.abs(longest.x2 - longest.x1) <= 1e-9 && longest.y2 < longest.y1) ? -1 : 1;
    const axis: Axis = { ux: (flip * (longest.x2 - longest.x1)) / lengthOf(longest), uy: (flip * (longest.y2 - longest.y1)) / lengthOf(longest) };
    const tracks = group.map((s): Track => {
      const [a, b] = [along(axis, [s.x1, s.y1]), along(axis, [s.x2, s.y2])];
      return { offset: (across(axis, [s.x1, s.y1]) + across(axis, [s.x2, s.y2])) / 2, from: Math.min(a, b), to: Math.max(a, b), shape: s.shape };
    });
    const starts = [...tracks].sort((a, b) => a.from - b.from);
    const ends = [...tracks].sort((a, b) => a.to - b.to);
    const cuts = tracks.flatMap((t) => [t.from, t.to]).sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - (all[i - 1] ?? 0) > 1e-6);

    const pieces: WallPiece[] = [];
    const active: Track[] = [];
    let open = new Map<string, { piece: WallPiece; to: number }>();
    const close = (list: Map<string, { piece: WallPiece; to: number }>) => {
      for (const { piece, to } of list.values()) pieces.push({ ...piece, to });
    };
    let [s, e] = [0, 0];
    cuts.forEach((from, i) => {
      const to = cuts[i + 1] ?? from;
      for (let t = ends[e]; t && t.to <= from + 1e-6; t = ends[e += 1]) active.splice(active.indexOf(t), 1);
      for (let t = starts[s]; t && t.from <= from + 1e-6; t = starts[s += 1]) {
        if (t.to <= from + 1e-6) continue;
        let [low, high] = [0, active.length];
        while (low < high) {
          const middle = (low + high) >> 1;
          if ((active[middle]?.offset ?? 0) < t.offset) low = middle + 1;
          else high = middle;
        }
        active.splice(low, 0, t);
      }
      const now = new Map<string, { piece: WallPiece; to: number }>();
      for (let k = 0; k < active.length;) {
        const first = active[k];
        let last = first;
        for (k += 1; first && last && k < active.length; k += 1) {
          const next = active[k];
          if (!next || next.offset - last.offset > limits.wallLayer || next.offset - first.offset > thickest) break;
          last = next;
        }
        if (!first || !last) break;
        const single = last.offset - first.offset < SAME_M;
        const key = `${String(Math.round(first.offset / SAME_M))}:${String(Math.round(last.offset / SAME_M))}`;
        const before = open.get(key);
        open.delete(key);
        now.set(key, {
          piece: before?.piece ?? {
            axis, low: first.offset, high: single ? first.offset : last.offset, from, to, shapes: [first.shape, last.shape],
          },
          to,
        });
      }
      close(open);
      open = now;
    });
    close(open);

    // Where walls meet, some of their lines are trimmed. The rest looks like a short, slightly thinner wall.
    pieces.sort((a, b) => a.from - b.from);
    const near = (a: number, b: number) => Math.abs(a - b) <= STEP_M * 2;
    pieces.forEach((stub, k) => {
      if (stub.to - stub.from > thickest || thicknessOf(stub) < thinnest) return;
      const beside = pieces.find((p) => p !== stub && (near(p.to, stub.from) || near(stub.to, p.from)) && thicknessOf(p) > thicknessOf(stub) + STEP_M && p.to - p.from > stub.to - stub.from
        && stub.low - p.low < JUNCTION_M && p.high - stub.high < JUNCTION_M && p.low <= stub.low + STEP_M && p.high >= stub.high - STEP_M);
      if (beside) pieces[k] = { ...stub, low: beside.low, high: beside.high };
    });
    // Small steps of a face do not make a new wall.
    const joined: WallPiece[] = [];
    for (const piece of pieces) {
      const k = joined.findLastIndex((p) => Math.abs(p.low - piece.low) <= STEP_M && Math.abs(p.high - piece.high) <= STEP_M && Math.abs(p.to - piece.from) <= STEP_M * 2);
      const before = joined[k];
      if (before) joined[k] = { ...before, to: piece.to };
      else joined.push(piece);
    }
    return joined.filter((p) => {
      const [length, thickness] = [p.to - p.from, thicknessOf(p)];
      // The short lines across the ends of walls are no walls themselves.
      return thickness === 0 ? length > thickest : thickness >= thinnest && length >= thickness;
    });
  });
};

export interface Stretch {
  readonly axis: Axis;
  readonly low: number;
  readonly high: number;
  readonly from: number;
  readonly to: number;
}

/** A stretch across `axis` in the coordinates of `axis`, or null when it does not run at a right angle. */
const turned = (r: Stretch, axis: Axis): Stretch | null => {
  if (Math.abs(r.axis.ux * axis.ux + r.axis.uy * axis.uy) > 0.02) return null;
  const [a, b] = [place(r.axis, r.from, r.low), place(r.axis, r.to, r.high)];
  const [ts, os] = [[along(axis, a), along(axis, b)], [across(axis, a), across(axis, b)]];
  return { axis, from: Math.min(...ts), to: Math.max(...ts), low: Math.min(...os), high: Math.max(...os) };
};
const close = (a: number, b: number): boolean => Math.abs(a - b) <= JUNCTION_M;

/** Finds the stretches near one end of another. Corner filling moves ends by a wall thickness at most, which `reach` allows for. */
const neighbours = (stretches: readonly Stretch[], reach: number) => {
  const index = new SegmentIndex(stretches.map((p) => segment(place(p.axis, p.from, (p.low + p.high) / 2), place(p.axis, p.to, (p.low + p.high) / 2))));
  return (p: Stretch, t: number): number[] => {
    const [x, y] = place(p.axis, t, (p.low + p.high) / 2);
    return index.near(grow([x, y, x, y], reach));
  };
};

/** Pairs that one wall is made of: they touch, or the wall that meets them there interrupts one of their faces. */
export const joinedAcross = (parts: readonly Stretch[], limits: Profile['limitsM']): [number, number][] => {
  const thickest = limits.wallThickness[1];
  const around = neighbours(parts, thickest * 2);
  return parts.flatMap((p, i): [number, number][] => {
    const beside = around(p, p.to);
    const next = beside.flatMap((k) => {
      const q = parts[k];
      return q && k !== i && q.axis === p.axis && q.from > p.to - TOUCH_M && q.from - p.to <= thickest && close(q.low, p.low) && close(q.high, p.high) ? [{ q, k }] : [];
    }).sort((a, b) => a.q.from - b.q.from)[0];
    if (!next) return [];
    const meets = next.q.from - p.to <= TOUCH_M || beside.some((k) => {
      const r = parts[k];
      const t = r ? turned(r, p.axis) : null;
      return t !== null && close(t.from, p.to) && close(t.to, next.q.from) && t.low <= p.high + JUNCTION_M && t.high >= p.low - JUNCTION_M;
    });
    return meets ? [[i, next.k]] : [];
  });
};

/** Takes the ends of walls that meet in a corner through to the outer face, one of the two in each corner. */
export const fillCorners = <T extends Stretch>(walls: readonly T[], limits: Profile['limitsM']): T[] => {
  const around = neighbours(walls, limits.wallThickness[1] * 2);
  const result = [...walls];
  walls.forEach((wall, i) => {
    let { from, to } = wall;
    for (const k of new Set([...around(wall, from), ...around(wall, to)])) {
      const r = result[k];
      const t = r ? turned(r, wall.axis) : null;
      // The other wall must stop at this one; when it passes, the corner is full already.
      if (!t || !(close(t.low, wall.high) || close(t.high, wall.low))) continue;
      if (close(t.to, from)) from = t.from;
      else if (close(t.from, to)) to = t.to;
    }
    result[i] = { ...wall, from, to };
  });
  return result;
};
