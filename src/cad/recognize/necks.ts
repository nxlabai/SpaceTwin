import type { Point } from '../../core/geometry.ts';
import type { Regions } from './grid.ts';
import { Groups, distance, segment } from './segments.ts';
import type { Segment, SegmentIndex } from './segments.ts';

/** Narrowest place on the widest way between two rooms that share a region. */
export interface Neck {
  /** Indices of the seeds on both sides; -1 is outside the building. */
  readonly between: readonly [number, number];
  readonly at: Point;
  readonly widthM: number;
}

/** Regions with more cells than this are searched in larger steps first. */
const MAX_CELLS = 1_500_000;

/** A leader can end this far from the free floor, on a wall line. */
const SEED_REACH_M = 0.5;

/**
 * Floods a region from all seeds at once, widest places first. Where two floods meet first is the
 * neck between them. Returns the necks that hold all seeds together, not every pair.
 */
export const findNecks = (regions: Regions, label: number, seeds: readonly Point[]): Neck[] => {
  const runs = regions.runs(label);
  const box = { left: Infinity, right: 0, low: Infinity, high: 0 };
  for (const r of runs) {
    box.left = Math.min(box.left, r.from);
    box.right = Math.max(box.right, r.to);
    box.low = Math.min(box.low, r.row);
    box.high = Math.max(box.high, r.row + 1);
  }
  const outside = regions.outside.has(label);
  let step = Math.max(1, Math.ceil(Math.sqrt(((box.right - box.left) * (box.high - box.low)) / MAX_CELLS)));
  for (;;) {
    const necks = flood(regions, runs, [box.left, box.low, box.right, box.high], step, seeds, outside);
    // Large steps close narrow passages. Look closer when that separates the seeds.
    if (step === 1 || necks.length >= seeds.length - (outside ? 0 : 1)) return necks;
    step = Math.floor(step / 2);
  }
};

type Runs = ReturnType<Regions['runs']>;
const flood = (regions: Regions, runs: Runs, [left, low, right, high]: readonly [number, number, number, number], step: number, seeds: readonly Point[], outside: boolean): Neck[] => {
  const fine = regions.grid;
  const cell = fine.cell * step;
  const [x0, y0] = [fine.x0 + left * fine.cell, fine.y0 + low * fine.cell];
  const [w, h] = [Math.ceil((right - left) / step), Math.ceil((high - low) / step)];
  const centre = (i: number): Point => [x0 + ((i % w) + 0.5) * cell, y0 + (Math.floor(i / w) + 0.5) * cell];

  /** Free fine cells in each cell. A cell counts as free only when all of them are, so that no thin line is lost. */
  const free = new Uint16Array(w * h);
  for (const r of runs) {
    const y = Math.floor((r.row - low) / step) * w;
    for (let x = Math.floor((r.from - left) / step); x * step + left < r.to; x += 1) {
      free[y + x] = (free[y + x] ?? 0) + Math.min(r.to, (x + 1) * step + left) - Math.max(r.from, x * step + left);
    }
  }
  /** Distance to the nearest barrier in cells, 0 on barriers. Outside, the edge of the raster is no barrier. */
  const room = Float32Array.from(free, (n) => (n === step * step ? 1e6 : 0));
  const relax = (i: number, x: number, y: number, dx: number, dy: number) => {
    if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) {
      if (!outside) room[i] = 1;
      return;
    }
    room[i] = Math.min(room[i] ?? 0, (room[i + dy * w + dx] ?? 0) + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1));
  };
  for (let i = 0; i < w * h; i += 1) {
    if (room[i] === 0) continue;
    const [x, y] = [i % w, Math.floor(i / w)];
    relax(i, x, y, -1, 0);
    relax(i, x, y, -1, -1);
    relax(i, x, y, 0, -1);
    relax(i, x, y, 1, -1);
  }
  for (let i = w * h - 1; i >= 0; i -= 1) {
    if (room[i] === 0) continue;
    const [x, y] = [i % w, Math.floor(i / w)];
    relax(i, x, y, 1, 0);
    relax(i, x, y, 1, 1);
    relax(i, x, y, 0, 1);
    relax(i, x, y, -1, 1);
  }

  const owner = new Int32Array(w * h);
  const level = new Uint16Array(w * h);
  const queue: number[][] = [];
  const push = (i: number, value: number, seed: number) => {
    owner[i] = seed;
    level[i] = value;
    (queue[value] ??= []).push(i);
  };
  const width = (i: number) => Math.min(65535, Math.floor(room[i] ?? 0));
  seeds.forEach(([x, y], k) => {
    const [cx, cy] = [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
    const reach = Math.ceil(SEED_REACH_M / cell);
    // A leader can end on a wall line; start from the nearest free cell then.
    let [best, near] = [-1, Infinity];
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const i = (cy + dy) * w + cx + dx;
        if (cx + dx < 0 || cx + dx >= w || cy + dy < 0 || cy + dy >= h || !((room[i] ?? 0) > 0) || owner[i] !== 0) continue;
        if (dx * dx + dy * dy < near) [best, near] = [i, dx * dx + dy * dy];
      }
    }
    // Then climb to the middle of the room. A tag close to a wall would otherwise be reached through the door before its own flood starts.
    for (let from = -1; best !== from && best >= 0;) {
      from = best;
      const [bx, by] = [from % w, Math.floor(from / w)];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const i = (by + dy) * w + bx + dx;
          if (bx + dx < 0 || bx + dx >= w || by + dy < 0 || by + dy >= h || owner[i] !== 0) continue;
          if ((room[i] ?? 0) > (room[best] ?? 0)) best = i;
        }
      }
    }
    if (best >= 0) push(best, width(best), k + 1);
  });
  if (outside) {
    for (let i = 0; i < w * h; i += 1) {
      const [x, y] = [i % w, Math.floor(i / w)];
      if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && (room[i] ?? 0) > 0 && owner[i] === 0) push(i, width(i), seeds.length + 1);
    }
  }
  const meetings = new Map<number, { readonly a: number; readonly b: number; readonly value: number; readonly cell: number }>();
  for (let value = queue.length - 1; value >= 0; value -= 1) {
    const list = queue[value] ?? [];
    for (let k = 0; k < list.length; k += 1) {
      const i = list[k] ?? 0;
      const [x, mine] = [i % w, owner[i] ?? 0];
      for (let side = 0; side < 4; side += 1) {
        if (side === 0 ? x === 0 : side === 1 ? x === w - 1 : side === 2 ? i < w : i >= w * (h - 1)) continue;
        const next = i + (side === 0 ? -1 : side === 1 ? 1 : side === 2 ? -w : w);
        if (!((room[next] ?? 0) > 0)) continue;
        const theirs = owner[next] ?? 0;
        if (theirs === 0) {
          push(next, Math.min(value, width(next)), mine);
        } else if (theirs !== mine) {
          const [a, b] = [Math.min(mine, theirs), Math.max(mine, theirs)];
          const pass = Math.min(value, level[next] ?? 0);
          const key = a * (seeds.length + 2) + b;
          if (pass > (meetings.get(key)?.value ?? -1)) meetings.set(key, { a, b, value: pass, cell: i });
        }
      }
    }
  }
  const groups = new Groups(seeds.length + 2);
  return [...meetings.values()].sort((p, q) => q.value - p.value).flatMap((m): Neck[] => {
    if (groups.find(m.a) === groups.find(m.b)) return [];
    groups.join(m.a, m.b);
    const index = (k: number) => (k === seeds.length + 1 ? -1 : k - 1);
    return [{ between: [index(m.a), index(m.b)], at: centre(m.cell), widthM: 2 * m.value * cell }];
  });
};

/** Shortest line from barrier to barrier through a neck. */
export const cutAt = (neck: Neck, barriers: SegmentIndex): Segment | null => {
  const reach = neck.widthM / 2 + 0.3;
  /** Nearest barrier point from `p` in the half plane around a direction, not counting the barrier `p` lies on. */
  const towards = (p: Point, dx: number, dy: number, within: number, cos: number): Point | null => barriers.nearest(p, within, (_, [x, y]) => {
    const [ex, ey] = [x - p[0], y - p[1]];
    const length = Math.hypot(ex, ey);
    return length > 1e-6 && dx * ex + dy * ey > cos * Math.hypot(dx, dy) * length;
  })?.at ?? null;
  let first = barriers.nearest(neck.at, reach)?.at;
  let second = first && towards(neck.at, neck.at[0] - first[0], neck.at[1] - first[1], reach * 1.5, 0.5);
  // The neck is only known to one cell. Straighten the line between its two ends.
  for (let n = 0; n < 2 && first && second; n += 1) {
    first = towards(second, first[0] - second[0], first[1] - second[1], distance(first, second) + 1e-6, 0.8) ?? first;
    second = towards(first, second[0] - first[0], second[1] - first[1], distance(first, second) + 1e-6, 0.8) ?? second;
  }
  return first && second && distance(first, second) > 0.001 ? segment(first, second) : null;
};
