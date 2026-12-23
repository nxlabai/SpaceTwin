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

type Runs = ReturnType<Regions['runs']>;
/** Part of the raster in fine cells: from the first column and row up to, not including, the last. */
type Crop = readonly [left: number, low: number, right: number, high: number];

const stepFor = ([left, low, right, high]: Crop): number => Math.max(1, Math.ceil(Math.sqrt(((right - left) * (high - low)) / MAX_CELLS)));

/**
 * Floods a region from all seeds at once, widest places first. Where two floods meet first is the
 * neck between them. Returns the necks that hold all seeds together, not every pair.
 *
 * Large regions are flooded in large steps, which close narrow passages. A room that seems closed then is
 * looked at again on its own in small steps: the finest raster of a whole site would need gigabytes.
 */
export const findNecks = (regions: Regions, label: number, seeds: readonly Point[]): Neck[] => {
  const runs = regions.runs(label);
  const box: [number, number, number, number] = [Infinity, Infinity, 0, 0];
  for (const r of runs) {
    box[0] = Math.min(box[0], r.from);
    box[1] = Math.min(box[1], r.row);
    box[2] = Math.max(box[2], r.to);
    box[3] = Math.max(box[3], r.row + 1);
  }
  const outside = regions.outside.has(label);
  const all = seeds.map((_, i) => i);
  const step = stepFor(box);
  const first = flood(regions, runs, box, step, seeds, all, outside);
  const necks = [...first.necks];
  if (step === 1) return necks;

  // -1, the outside, is kept behind the last seed.
  const slot = (seed: number) => (seed < 0 ? seeds.length : seed);
  const groups = new Groups(seeds.length + 1);
  for (const n of necks) groups.join(slot(n.between[0]), slot(n.between[1]));
  const fine = regions.grid.cell;
  /** Rooms that no neck joins to the rest yet, the largest left out: something must be the rest. */
  const separate = () => {
    const members = new Map<number, number[]>();
    for (const i of [...all, ...(outside ? [seeds.length] : [])]) members.set(groups.find(i), [...members.get(groups.find(i)) ?? [], i]);
    const list = [...members.values()].map((own) => {
      const crop: [number, number, number, number] = [Infinity, Infinity, 0, 0];
      for (const i of own) {
        const reached = first.reached.get(i);
        if (!reached) continue;
        crop[0] = Math.min(crop[0], reached[0]);
        crop[1] = Math.min(crop[1], reached[1]);
        crop[2] = Math.max(crop[2], reached[2]);
        crop[3] = Math.max(crop[3], reached[3]);
      }
      return { own, crop, size: own.includes(seeds.length) ? Infinity : Math.max(0, crop[2] - crop[0]) * Math.max(0, crop[3] - crop[1]) };
    });
    return list.sort((p, q) => q.size - p.size).slice(1);
  };
  for (let progress = true; progress;) {
    progress = false;
    for (const { own, crop, size } of separate()) {
      // Another neck of this round may have joined the room already.
      const root = groups.find(own[0] ?? 0);
      if (own.some((i) => groups.find(i) !== root) || [...all, ...(outside ? [seeds.length] : [])].some((i) => groups.find(i) === root && !own.includes(i))) continue;
      const middle = seeds[own[0] ?? 0] ?? [0, 0];
      const [cx, cy] = [Math.floor((middle[0] - regions.grid.x0) / fine), Math.floor((middle[1] - regions.grid.y0) / fine)];
      // Cells beside a wall belong to no large cell, so the room reaches a little farther than its flood. A room smaller than one large cell has none.
      const margin = 3 * step + Math.ceil(SEED_REACH_M / fine);
      const from = size > 0 ? crop : [cx, cy, cx + 1, cy + 1] as const;
      const around: Crop = [Math.max(box[0], from[0] - margin), Math.max(box[1], from[1] - margin), Math.min(box[2], from[2] + margin), Math.min(box[3], from[3] + margin)];
      const inside = runs.flatMap((r) => (r.row < around[1] || r.row >= around[3] || r.to <= around[0] || r.from >= around[2] ? []
        : [{ row: r.row, from: Math.max(r.from, around[0]), to: Math.min(r.to, around[2]) }]));
      for (let small = Math.min(Math.floor(step / 2), stepFor(around)) || 1; ; small = Math.floor(small / 2)) {
        const neck = flood(regions, inside, around, small, seeds, own.filter((i) => i < seeds.length), true).necks.find((n) => n.between.includes(-1));
        if (neck) {
          const beyond = first.ownerNear(neck.at, own);
          const other = beyond ?? (outside ? -1 : all.find((i) => !own.includes(i)) ?? -1);
          necks.push({ ...neck, between: [Math.max(...neck.between), other] });
          groups.join(own[0] ?? 0, slot(other));
          progress = true;
          break;
        }
        if (small === 1) break;
      }
    }
  }
  return necks;
};

interface Flood {
  readonly necks: readonly Neck[];
  /** Fine cells around what each seed reached. */
  readonly reached: ReadonlyMap<number, Crop>;
  /** Seed whose flood is next to a place, other than some seeds. */
  readonly ownerNear: (at: Point, without: readonly number[]) => number | null;
}

/** With `open`, the edge of the raster is no barrier but a seed of its own, reported as -1. */
const flood = (regions: Regions, runs: Runs, [left, low, right, high]: Crop, step: number, allSeeds: readonly Point[], used: readonly number[], open: boolean): Flood => {
  const seeds = used.map((i) => allSeeds[i] ?? [0, 0] as Point);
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
  /** Distance to the nearest barrier in cells, 0 on barriers. */
  const room = Float32Array.from(free, (n) => (n === step * step ? 1e6 : 0));
  const relax = (i: number, x: number, y: number, dx: number, dy: number) => {
    if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) {
      if (!open) room[i] = 1;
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
  if (open) {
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
  const nameOf = (k: number) => used[k - 1] ?? -1;
  const necks = [...meetings.values()].sort((p, q) => q.value - p.value).flatMap((m): Neck[] => {
    if (groups.find(m.a) === groups.find(m.b)) return [];
    groups.join(m.a, m.b);
    return [{ between: [nameOf(m.a), nameOf(m.b)], at: centre(m.cell), widthM: 2 * m.value * cell }];
  });
  const boxes = used.map((): [number, number, number, number] => [Infinity, Infinity, 0, 0]);
  for (let i = 0; i < w * h; i += 1) {
    const mine = boxes[(owner[i] ?? 0) - 1];
    if (!mine) continue;
    const [x, y] = [left + (i % w) * step, low + Math.floor(i / w) * step];
    mine[0] = Math.min(mine[0], x);
    mine[1] = Math.min(mine[1], y);
    mine[2] = Math.max(mine[2], x + step);
    mine[3] = Math.max(mine[3], y + step);
  }
  const ownerNear = ([x, y]: Point, without: readonly number[]): number | null => {
    const [cx, cy] = [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
    let [best, near]: [number | null, number] = [null, Infinity];
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        if (cx + dx < 0 || cx + dx >= w || cy + dy < 0 || cy + dy >= h) continue;
        const k = owner[(cy + dy) * w + cx + dx] ?? 0;
        if (k === 0 || without.includes(nameOf(k)) || dx * dx + dy * dy >= near) continue;
        [best, near] = [nameOf(k), dx * dx + dy * dy];
      }
    }
    return best;
  };
  return { necks, reached: new Map(used.flatMap((seed, i) => (boxes[i] && boxes[i][2] > 0 ? [[seed, boxes[i]] as const] : []))), ownerNear };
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
