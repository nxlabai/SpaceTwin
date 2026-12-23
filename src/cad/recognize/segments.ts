import type { Point } from '../../core/geometry.ts';

/** Straight piece of a drawn line in plan metres. `shape` is its index in the flat drawing, or -1 for a line we added. */
export interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly shape: number;
}
export type Box = readonly [minX: number, minY: number, maxX: number, maxY: number];

export const segment = (a: Point, b: Point, shape = -1): Segment => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], shape });
export const lengthOf = (s: Segment): number => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
export const boxOf = (points: Iterable<Point>): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return [x0, y0, x1, y1];
};
export const grow = ([x0, y0, x1, y1]: Box, by: number): Box => [x0 - by, y0 - by, x1 + by, y1 + by];
export const segmentPoints = (list: Iterable<Segment>): Point[] => Array.from(list, (s): Point[] => [[s.x1, s.y1], [s.x2, s.y2]]).flat();

export const nearestOn = (s: Segment, [x, y]: Point): Point => {
  const [dx, dy] = [s.x2 - s.x1, s.y2 - s.y1];
  const t = Math.min(1, Math.max(0, ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy || 1)));
  return [s.x1 + t * dx, s.y1 + t * dy];
};
export const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const distanceTo = (s: Segment, p: Point): number => distance(nearestOn(s, p), p);

/** Distance from the line through a segment. */
export const offLine = (s: Segment, [x, y]: Point): number => Math.abs((x - s.x1) * (s.y2 - s.y1) - (y - s.y1) * (s.x2 - s.x1)) / (lengthOf(s) || 1);

/** Drops repeated corners, corners on a straight line and lines that run out and back. */
export const tidy = (points: readonly Point[]): Point[] => {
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

/** Finds the segments near a place without looking at all of them. */
export class SegmentIndex {
  readonly segments: readonly Segment[];
  readonly #size: number;
  readonly #cells = new Map<number, number[]>();
  readonly #seen: Uint32Array;
  #query = 0;

  constructor(segments: readonly Segment[], size = 0.5) {
    this.segments = segments;
    this.#size = size;
    this.#seen = new Uint32Array(segments.length);
    segments.forEach((s, i) => {
      // Walk along the longer axis, so that a long diagonal fills only the cells beside it.
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)) / size));
      for (let k = 0; k < steps; k += 1) {
        const at = (t: number): Point => [s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t];
        this.#visit(boxOf([at(k / steps), at((k + 1) / steps)]), (key) => {
          const list = this.#cells.get(key);
          if (!list) this.#cells.set(key, [i]);
          else if (list[list.length - 1] !== i) list.push(i);
        });
      }
    });
  }

  #visit([x0, y0, x1, y1]: Box, use: (key: number) => void): void {
    const cell = (v: number) => Math.floor(v / this.#size) + 1_000_000;
    for (let y = cell(y0); y <= cell(y1); y += 1) for (let x = cell(x0); x <= cell(x1); x += 1) use(y * 4_000_000 + x);
  }

  /** Indices of the segments that may touch a box. */
  near(box: Box): number[] {
    this.#query += 1;
    const found: number[] = [];
    this.#visit(box, (key) => {
      for (const i of this.#cells.get(key) ?? []) {
        if (this.#seen[i] === this.#query) continue;
        this.#seen[i] = this.#query;
        found.push(i);
      }
    });
    return found;
  }

  /** Nearest point on any segment within `reach`. */
  nearest(p: Point, reach: number, accept: (s: Segment, at: Point) => boolean = () => true): { readonly at: Point; readonly distance: number } | null {
    let best: { at: Point; distance: number } | null = null;
    for (const i of this.near(grow([p[0], p[1], p[0], p[1]], reach))) {
      const s = this.segments[i];
      if (!s) continue;
      const at = nearestOn(s, p);
      const d = distance(at, p);
      if (d <= reach && (!best || d < best.distance) && accept(s, at)) best = { at, distance: d };
    }
    return best;
  }
}

/** Finds the boxes that contain a point. */
export class BoxIndex {
  readonly #boxes: readonly Box[];
  readonly #size: number;
  readonly #cells = new Map<string, number[]>();

  constructor(boxes: readonly Box[], size = 1) {
    [this.#boxes, this.#size] = [boxes, size];
    boxes.forEach(([x0, y0, x1, y1], i) => {
      for (let y = Math.floor(y0 / size); y <= Math.floor(y1 / size); y += 1) {
        for (let x = Math.floor(x0 / size); x <= Math.floor(x1 / size); x += 1) {
          const key = `${String(x)},${String(y)}`;
          const list = this.#cells.get(key);
          if (list) list.push(i);
          else this.#cells.set(key, [i]);
        }
      }
    });
  }

  /** In the order of the list. */
  at([x, y]: Point): number[] {
    return (this.#cells.get(`${String(Math.floor(x / this.#size))},${String(Math.floor(y / this.#size))}`) ?? []).filter((i) => {
      const box = this.#boxes[i];
      return box && x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3];
    });
  }
}

/** Corners of the smallest convex outline around points, counterclockwise. */
export const convexHull = (points: readonly Point[]): Point[] => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      for (;;) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if (!a || !b || (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
};

/** Groups things that are linked in pairs. */
export class Groups {
  readonly #parent: Int32Array;

  constructor(size: number) {
    this.#parent = Int32Array.from({ length: size }, (_, i) => i);
  }

  find(i: number): number {
    let root = i;
    for (let next = this.#parent[root] ?? root; next !== root; next = this.#parent[root] ?? root) root = next;
    for (let at = i; at !== root;) {
      const next = this.#parent[at] ?? root;
      this.#parent[at] = root;
      at = next;
    }
    return root;
  }

  join(a: number, b: number): void {
    const [p, q] = [this.find(a), this.find(b)];
    if (p !== q) this.#parent[Math.max(p, q)] = Math.min(p, q);
  }

  lists(): number[][] {
    const lists = new Map<number, number[]>();
    this.#parent.forEach((_, i) => {
      const root = this.find(i);
      const list = lists.get(root);
      if (list) list.push(i);
      else lists.set(root, [i]);
    });
    return [...lists.values()];
  }
}
