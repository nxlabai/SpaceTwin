import type { Point } from '../../core/geometry.ts';
import { Groups } from './segments.ts';
import type { Box } from './segments.ts';

/**
 * Raster of barriers that stores only the blocked stretch of each row. A dense raster of a site of
 * 1 km at 20 mm would need gigabytes; this needs memory for the lines alone.
 */
export class Grid {
  readonly cell: number;
  readonly x0: number;
  readonly y0: number;
  readonly width: number;
  readonly height: number;
  readonly #rows: number[][];

  constructor([minX, minY, maxX, maxY]: Box, cell: number) {
    this.cell = cell;
    this.x0 = minX;
    this.y0 = minY;
    this.width = Math.max(1, Math.ceil((maxX - minX) / cell));
    this.height = Math.max(1, Math.ceil((maxY - minY) / cell));
    this.#rows = Array.from({ length: this.height }, () => []);
  }

  /** Blocks the cells `from` to `to` of a row, both included. */
  block(row: number, from: number, to: number): void {
    const [a, b] = [Math.max(0, from), Math.min(this.width - 1, to)];
    if (a <= b) this.#rows[row]?.push(a, b);
  }

  /** Blocks every cell the line touches, so that no path of side-by-side cells crosses it. */
  line(a: Point, b: Point): void {
    const [low, high] = a[1] <= b[1] ? [a, b] : [b, a];
    const [xl, yl] = [(low[0] - this.x0) / this.cell, (low[1] - this.y0) / this.cell];
    const [xh, yh] = [(high[0] - this.x0) / this.cell, (high[1] - this.y0) / this.cell];
    const slope = yh === yl ? 0 : (xh - xl) / (yh - yl);
    const last = Math.min(this.height - 1, Math.floor(yh));
    for (let row = Math.max(0, Math.floor(yl)); row <= last; row += 1) {
      const from = yh === yl ? xl : xl + slope * (Math.max(row, yl) - yl);
      const to = yh === yl ? xh : xl + slope * (Math.min(row + 1, yh) - yl);
      this.block(row, Math.floor(Math.min(from, to)), Math.floor(Math.max(from, to)));
    }
  }

  /** Blocks the cells whose centre lies inside an outline, and the outline itself. */
  fill(outline: readonly Point[]): void {
    const corners = outline.map(([x, y]): Point => [(x - this.x0) / this.cell, (y - this.y0) / this.cell]);
    const ys = corners.map((p) => p[1]);
    for (let row = Math.max(0, Math.floor(Math.min(...ys))); row <= Math.min(this.height - 1, Math.floor(Math.max(...ys))); row += 1) {
      const y = row + 0.5;
      const xs = corners.flatMap(([ax, ay], i): number[] => {
        const [bx, by] = corners[(i + 1) % corners.length] ?? [ax, ay];
        return (ay <= y) === (by <= y) ? [] : [ax + ((bx - ax) * (y - ay)) / (by - ay)];
      }).sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) this.block(row, Math.ceil((xs[i] ?? 0) - 0.5), Math.floor((xs[i + 1] ?? 0) - 0.5));
    }
    outline.forEach((p, i) => { this.line(p, outline[(i + 1) % outline.length] ?? p); });
  }

  /** Splits the free cells into connected regions. */
  regions(): Regions {
    const rowStart = new Uint32Array(this.height + 1);
    const [starts, ends]: [number[], number[]] = [[], []];
    this.#rows.forEach((list, row) => {
      rowStart[row] = starts.length;
      const pairs = Array.from({ length: list.length / 2 }, (_, i): [number, number] => [list[i * 2] ?? 0, list[i * 2 + 1] ?? 0]).sort((a, b) => a[0] - b[0]);
      let free = 0;
      for (const [from, to] of pairs) {
        if (from > free) {
          starts.push(free);
          ends.push(from);
        }
        free = Math.max(free, to + 1);
      }
      if (free < this.width) {
        starts.push(free);
        ends.push(this.width);
      }
    });
    rowStart[this.height] = starts.length;
    return new Regions(this, rowStart, Int32Array.from(starts), Int32Array.from(ends));
  }
}

/** Free cells as runs, one label for each connected region. */
export class Regions {
  readonly grid: Grid;
  readonly #rowStart: Uint32Array;
  readonly #start: Int32Array;
  readonly #end: Int32Array;
  readonly #label: Int32Array;
  readonly #row: Int32Array;
  /** Runs of each region. */
  readonly #members: readonly (readonly number[])[];
  /** Regions that touch the edge of the raster are outside every room. */
  readonly outside: ReadonlySet<number>;

  constructor(grid: Grid, rowStart: Uint32Array, start: Int32Array, end: Int32Array) {
    this.grid = grid;
    this.#rowStart = rowStart;
    this.#start = start;
    this.#end = end;
    this.#label = new Int32Array(start.length);
    this.#row = new Int32Array(start.length);
    const groups = new Groups(start.length);
    for (let row = 0; row < grid.height; row += 1) {
      const [first, next, after] = [rowStart[row] ?? 0, rowStart[row + 1] ?? 0, rowStart[row + 2] ?? 0];
      this.#row.fill(row, first, next);
      if (row + 1 === grid.height) break;
      for (let i = first, j = next; i < next && j < after;) {
        if (Math.max(start[i] ?? 0, start[j] ?? 0) < Math.min(end[i] ?? 0, end[j] ?? 0)) groups.join(i, j);
        if ((end[i] ?? 0) < (end[j] ?? 0)) i += 1;
        else j += 1;
      }
    }
    this.#members = groups.lists();
    const outside = new Set<number>();
    this.#members.forEach((runs, label) => {
      for (const i of runs) {
        this.#label[i] = label;
        const row = this.#row[i];
        if (start[i] === 0 || end[i] === grid.width || row === 0 || row === grid.height - 1) outside.add(label);
      }
    });
    this.outside = outside;
  }

  get count(): number {
    return this.#members.length;
  }

  areaM2(label: number): number {
    return (this.#members[label] ?? []).reduce((sum, i) => sum + (this.#end[i] ?? 0) - (this.#start[i] ?? 0), 0) * this.grid.cell ** 2;
  }

  /** Rows and columns [from, to) of a region. */
  runs(label: number): { readonly row: number; readonly from: number; readonly to: number }[] {
    return (this.#members[label] ?? []).map((i) => ({ row: this.#row[i] ?? 0, from: this.#start[i] ?? 0, to: this.#end[i] ?? 0 }));
  }

  /** Region at a place, or null on a barrier or outside the raster. */
  at([x, y]: Point): number | null {
    const [column, row] = [Math.floor((x - this.grid.x0) / this.grid.cell), Math.floor((y - this.grid.y0) / this.grid.cell)];
    if (row < 0 || row >= this.grid.height) return null;
    let [low, high] = [this.#rowStart[row] ?? 0, (this.#rowStart[row + 1] ?? 0) - 1];
    while (low <= high) {
      const middle = (low + high) >> 1;
      if ((this.#end[middle] ?? 0) <= column) low = middle + 1;
      else if ((this.#start[middle] ?? 0) > column) high = middle - 1;
      else return this.#label[middle] ?? null;
    }
    return null;
  }

  /** As `at`, but also finds a region next to the barrier the point lies on. */
  near(p: Point, reach: number): number | null {
    for (let r = 0; r <= reach; r += this.grid.cell) {
      const turns = r === 0 ? 1 : 16;
      for (let k = 0; k < turns; k += 1) {
        const found = this.at([p[0] + r * Math.cos((k * 2 * Math.PI) / turns), p[1] + r * Math.sin((k * 2 * Math.PI) / turns)]);
        if (found !== null) return found;
      }
    }
    return null;
  }

  /** Free area of each region inside an outline, in square metres. */
  within(outline: readonly Point[]): Map<number, number> {
    const shares = new Map<number, number>();
    const { cell, x0, y0, height } = this.grid;
    const ys = outline.map((p) => (p[1] - y0) / cell);
    for (let row = Math.max(0, Math.floor(Math.min(...ys))); row < Math.min(height, Math.ceil(Math.max(...ys))); row += 1) {
      const y = y0 + (row + 0.5) * cell;
      const xs = outline.flatMap(([ax, ay], i): number[] => {
        const [bx, by] = outline[(i + 1) % outline.length] ?? [ax, ay];
        return (ay <= y) === (by <= y) ? [] : [(ax + ((bx - ax) * (y - ay)) / (by - ay) - x0) / cell];
      }).sort((p, q) => p - q);
      for (let i = this.#rowStart[row] ?? 0; i < (this.#rowStart[row + 1] ?? 0); i += 1) {
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const shared = Math.min(this.#end[i] ?? 0, xs[k + 1] ?? 0) - Math.max(this.#start[i] ?? 0, xs[k] ?? 0);
          const label = this.#label[i] ?? 0;
          if (shared > 0) shares.set(label, (shares.get(label) ?? 0) + shared * cell * cell);
        }
      }
    }
    return shares;
  }

  /** Outlines along the cell edges, the region on the left. The outer one runs counterclockwise, holes clockwise. */
  contours(label: number): Point[][] {
    const { width } = this.grid;
    const next = new Map<number, number[]>();
    const vertex = (x: number, y: number) => y * (width + 1) + x;
    const edge = (from: number, to: number) => {
      const list = next.get(from);
      if (list) list.push(to);
      else next.set(from, [to]);
    };
    const members = this.#members[label] ?? [];
    /** Cells [from, to) of a row that border no cell of this region in the row beside it. */
    const bare = (row: number, from: number, to: number, use: (x: number) => void) => {
      let x = from;
      const last = row < 0 || row >= this.grid.height ? 0 : this.#rowStart[row + 1] ?? 0;
      let [low, high] = [row < 0 || row >= this.grid.height ? 0 : this.#rowStart[row] ?? 0, last];
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((this.#end[middle] ?? 0) <= from) low = middle + 1;
        else high = middle;
      }
      for (let i = low; i < last && (this.#start[i] ?? 0) < to; i += 1) {
        if (this.#label[i] !== label) continue;
        for (; x < (this.#start[i] ?? 0); x += 1) use(x);
        x = Math.max(x, this.#end[i] ?? 0);
      }
      for (; x < to; x += 1) use(x);
    };
    for (const i of members) {
      const [row, from, to] = [this.#row[i] ?? 0, this.#start[i] ?? 0, this.#end[i] ?? 0];
      edge(vertex(to, row), vertex(to, row + 1));
      edge(vertex(from, row + 1), vertex(from, row));
      bare(row - 1, from, to, (x) => { edge(vertex(x, row), vertex(x + 1, row)); });
      bare(row + 1, from, to, (x) => { edge(vertex(x + 1, row + 1), vertex(x, row + 1)); });
    }
    const loops: Point[][] = [];
    const at = (v: number): Point => [v % (width + 1), Math.floor(v / (width + 1))];
    for (const first of next.keys()) {
      while ((next.get(first)?.length ?? 0) > 0) {
        const loop: Point[] = [];
        let [v, before] = [first, first];
        do {
          loop.push(at(v));
          const options = next.get(v) ?? [];
          let pick = 0;
          if (options.length > 1) {
            // Two cells touch at a corner only. A left turn stays with the cell we came along.
            const [p, q] = [at(before), at(v)];
            pick = Math.max(0, options.findIndex((o) => (q[0] - p[0]) * (at(o)[1] - q[1]) - (q[1] - p[1]) * (at(o)[0] - q[0]) > 0));
          }
          before = v;
          v = options.splice(pick, 1)[0] ?? first;
        } while (v !== first);
        loops.push(loop);
      }
    }
    return loops;
  }
}
