import { ShapeUtils, Vector2 } from 'three';
import type { Point } from '../core/geometry.ts';
import { SURFACES } from './surfaces.ts';
import type { Surface } from './surfaces.ts';

/** Triangles, three corners each, in plan coordinates with z up. */
export interface Mesh {
  readonly position: Float32Array;
  readonly normal: Int8Array;
  /** Index in `SURFACES` for each corner. */
  readonly surface: Uint8Array;
}

const signedArea = (ring: readonly Point[]): number => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
  return sum + x * ny - nx * y;
}, 0) / 2;
/** Neighbours in one place would give edges without a direction. */
const cleaned = (ring: readonly Point[]): Point[] => ring.filter((p, i) => {
  const next = ring[(i + 1) % ring.length] ?? p;
  return Math.abs(next[0] - p[0]) + Math.abs(next[1] - p[1]) > 1e-6;
});
/** Outlines run counterclockwise and holes clockwise, so that the free side is always on the right. */
const directed = (ring: readonly Point[], hole: boolean): Point[] => {
  const list = cleaned(ring);
  return signedArea(list) > 0 === hole ? list.reverse() : list;
};

/** Moves every edge to its left by `by`, that is inwards. Sharp corners are cut, so that they do not run away. */
const inset = (ring: readonly Point[], by: number): Point[] => ring.map(([x, y], i): Point => {
  const [px, py] = ring[(i + ring.length - 1) % ring.length] ?? [x, y];
  const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
  const [a, b] = [Math.hypot(x - px, y - py) || 1, Math.hypot(nx - x, ny - y) || 1];
  const [ux, uy, vx, vy] = [-(y - py) / a, (x - px) / a, -(ny - y) / b, (nx - x) / b];
  const scale = by / Math.max(0.5, 1 + ux * vx + uy * vy);
  return [x + (ux + vx) * scale, y + (uy + vy) * scale];
});

type Triangle = readonly [Point, Point, Point];
/** Splits a triangle at every corner that lies on one of its edges, as with columns in a row. Otherwise the floor has pinholes there. */
const divided = (triangle: Triangle, corners: readonly Point[]): Triangle[] => {
  for (const [a, b, c] of [triangle, [triangle[1], triangle[2], triangle[0]], [triangle[2], triangle[0], triangle[1]]] satisfies Triangle[]) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    const on = corners.find(([x, y]) => {
      const along = ((x - a[0]) * dx + (y - a[1]) * dy) / length;
      return along > 1e-6 && along < length - 1e-6 && Math.abs((x - a[0]) * dy - (y - a[1]) * dx) < 1e-6 * length;
    });
    if (on) return [...divided([a, on, c], corners), ...divided([on, b, c], corners)];
  }
  return [triangle];
};

export class MeshBuilder {
  #position = new Float32Array(3 * 4096);
  #normal = new Int8Array(3 * 4096);
  #surface = new Uint8Array(4096);
  #count = 0;

  get corners(): number {
    return this.#count;
  }

  #corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, surface: number): void {
    if (this.#count === this.#surface.length) {
      const grown = <T extends Float32Array | Int8Array | Uint8Array>(old: T, next: T): T => {
        next.set(old);
        return next;
      };
      this.#position = grown(this.#position, new Float32Array(this.#position.length * 2));
      this.#normal = grown(this.#normal, new Int8Array(this.#normal.length * 2));
      this.#surface = grown(this.#surface, new Uint8Array(this.#surface.length * 2));
    }
    const at = this.#count * 3;
    this.#position[at] = x;
    this.#position[at + 1] = y;
    this.#position[at + 2] = z;
    this.#normal[at] = Math.round(nx * 127);
    this.#normal[at + 1] = Math.round(ny * 127);
    this.#normal[at + 2] = Math.round(nz * 127);
    this.#surface[this.#count] = surface;
    this.#count += 1;
  }

  /** Level area, seen from above. */
  flat(rings: readonly (readonly Point[])[], z: number, surface: Surface): this {
    const [outline = [], ...holes] = rings.map((r, i) => directed(r, i > 0)).filter((r, i) => i === 0 || r.length >= 3);
    if (outline.length < 3) return this;
    const all = [...outline, ...holes.flat()];
    const index = SURFACES.indexOf(surface);
    const to = (ring: readonly Point[]) => ring.map(([x, y]) => new Vector2(x, y));
    for (const [i = 0, j = 0, k = 0] of ShapeUtils.triangulateShape(to(outline), holes.map(to))) {
      const [a, b, c] = [all[i], all[j], all[k]];
      if (!a || !b || !c) continue;
      const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const triangle: Triangle = turn >= 0 ? [a, b, c] : [a, c, b];
      for (const part of holes.length > 0 ? divided(triangle, all) : [triangle]) for (const p of part) this.#corner(p[0], p[1], z, 0, 0, 1, index);
    }
    return this;
  }

  /** Upright or sloping band between two rings with the same corners. */
  #band(low: readonly Point[], high: readonly Point[], fromZ: number, toZ: number, rise: number, surface: number): void {
    low.forEach((a, i) => {
      const k = (i + 1) % low.length;
      const [b, c, d] = [low[k] ?? a, high[k] ?? a, high[i] ?? a];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [nx, ny] = [((b[1] - a[1]) / length) * Math.sqrt(1 - rise * rise), (-(b[0] - a[0]) / length) * Math.sqrt(1 - rise * rise)];
      this.#corner(a[0], a[1], fromZ, nx, ny, rise, surface);
      this.#corner(b[0], b[1], fromZ, nx, ny, rise, surface);
      this.#corner(c[0], c[1], toZ, nx, ny, rise, surface);
      this.#corner(a[0], a[1], fromZ, nx, ny, rise, surface);
      this.#corner(c[0], c[1], toZ, nx, ny, rise, surface);
      this.#corner(d[0], d[1], toZ, nx, ny, rise, surface);
    });
  }

  /** Upright body with a level top. With `edge` its upper edges are cut off at 45 degrees, which catches the light. */
  prism(rings: readonly (readonly Point[])[], fromZ: number, toZ: number, side: Surface, top: Surface = side, edge = 0): this {
    const sides = rings.map((r, i) => directed(r, i > 0)).filter((r) => r.length >= 3);
    const index = SURFACES.indexOf(side);
    const cut = Math.min(edge, (toZ - fromZ) / 3);
    for (const ring of sides) this.#band(ring, ring, fromZ, toZ - cut, 0, index);
    if (cut <= 0) return this.flat(sides, toZ, top);
    const inner = sides.map((ring) => inset(ring, cut));
    sides.forEach((ring, i) => { this.#band(ring, inner[i] ?? ring, toZ - cut, toZ, Math.SQRT1_2, index); });
    return this.flat(inner, toZ, top);
  }

  /** Body that is closed below as well, so that it can be cut open. */
  solid(rings: readonly (readonly Point[])[], fromZ: number, toZ: number, side: Surface, top: Surface = side): this {
    const first = this.#count;
    this.flat(rings, fromZ, side);
    // Seen from below: the corners the other way round.
    for (let i = first; i < this.#count; i += 3) {
      const [p, q] = [this.#position.slice(i * 3, i * 3 + 3), this.#position.slice(i * 3 + 3, i * 3 + 6)];
      this.#position.set(q, i * 3);
      this.#position.set(p, i * 3 + 3);
      for (const k of [0, 1, 2]) this.#normal[(i + k) * 3 + 2] = -127;
    }
    return this.prism(rings, fromZ, toZ, side, top);
  }

  build(): Mesh {
    return { position: this.#position.slice(0, this.#count * 3), normal: this.#normal.slice(0, this.#count * 3), surface: this.#surface.slice(0, this.#count) };
  }
}
