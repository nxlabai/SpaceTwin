import { contains } from '../core/geometry.ts';
import type { Point, Region } from '../core/geometry.ts';
import { itemModel } from '../core/item-model.ts';
import type { Solid } from '../core/item-model.ts';
import type { FloorPlan } from '../core/schema/index.ts';
import { floorLooks } from './finishes.ts';
import type { FloorLook } from './finishes.ts';
import { band } from './footprint.ts';
import { MeshBuilder } from './mesh.ts';
import type { Mesh } from './mesh.ts';
import type { Surface } from './surfaces.ts';

/** Walls are cut at this height, so that one can look into the rooms. */
export const CUT_M = 2.7;
const FRAME_M = 0.05;
const LEAF_M = 0.045;
/** Longest pane of a window. The drawing's own mullions are not read yet, so this is an estimate. */
const PANE_M = 1.5;
const EDGE_M = 0.012;
const OVERLAP_M = 0.002;
const SKIRTING_M = { height: 0.1, depth: 0.012 } as const;
const SAMPLE_M = 0.1;
const LINING_M = 0.1;
/** Lines on the floor around machines of at least this size. */
const SAFETY_M = { distance: 0.5, width: 0.08, fromM2: 3 } as const;

type Segment = readonly [Point, Point];
type Opening = FloorPlan['openings'][number];

export interface PlanMeshes {
  /** Floors, walls, columns, doors and window frames. */
  /** Level floors, without what stands on them. */
  readonly floors: Mesh;
  /** Walls, columns, doors and frames. Each part is closed all around. */
  readonly structure: Mesh;
  readonly items: Mesh;
  readonly glass: Mesh;
  /** Wall over doors and windows. A view from above leaves it out, so that openings show as gaps. */
  readonly lintels: Mesh;
  readonly looks: ReadonlyMap<string, FloorLook>;
}

const shown = <T extends { readonly status: string }>(list: readonly T[]): T[] => list.filter((e) => e.status !== 'rejected');
const mix = ([ax, ay]: Point, [bx, by]: Point, t: number): Point => [ax + (bx - ax) * t, ay + (by - ay) * t];
const lengthOf = ([a, b]: Segment): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Finds outlines near a place without looking at all of them. */
class Shapes {
  readonly #cells = new Map<string, Region[]>();

  add(region: Region): void {
    const [xs, ys] = [(region[0] ?? []).map((p) => p[0]), (region[0] ?? []).map((p) => p[1])];
    for (let x = Math.floor(Math.min(...xs) / 4); x <= Math.floor(Math.max(...xs) / 4); x += 1) {
      for (let y = Math.floor(Math.min(...ys) / 4); y <= Math.floor(Math.max(...ys) / 4); y += 1) {
        const key = `${String(x)},${String(y)}`;
        const list = this.#cells.get(key);
        if (list) list.push(region);
        else this.#cells.set(key, [region]);
      }
    }
  }

  has(p: Point): boolean {
    return (this.#cells.get(`${String(Math.floor(p[0] / 4))},${String(Math.floor(p[1] / 4))}`) ?? []).some((r) => contains(r, p));
  }
}

/** Stretches of a line, from 0 to 1, where `keep` holds. */
const stretches = (line: Segment, keep: (p: Point) => boolean): (readonly [number, number])[] => {
  const steps = Math.max(1, Math.ceil(lengthOf(line) / SAMPLE_M));
  const found: [number, number][] = [];
  for (let i = 0; i < steps; i += 1) {
    if (!keep(mix(line[0], line[1], (i + 0.5) / steps))) continue;
    const last = found[found.length - 1];
    if (last && Math.abs(last[1] - i / steps) < 1e-9) last[1] = (i + 1) / steps;
    else found.push([i / steps, (i + 1) / steps]);
  }
  return found;
};

/** One leaf, open at a right angle as drawings show it, or closed. */
const leaf = (mesh: MeshBuilder, hinge: Point, end: Point, height: number) => {
  mesh.solid([band([hinge, end], LEAF_M)], 0.01, height, 'door', 'door');
  const grip: Segment = [mix(hinge, end, 0.86), mix(hinge, end, 0.93)];
  if (lengthOf([hinge, end]) > 0.5) mesh.solid([band(grip, LEAF_M + 0.1)], 1, 1.03, 'handle');
};

const doorLeaves = (mesh: MeshBuilder, { spanM: [a, b], swing }: Opening, height: number) => {
  const width = lengthOf([a, b]);
  const [ux, uy] = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const inside: Segment = [mix(a, b, FRAME_M / width), mix(a, b, 1 - FRAME_M / width)];
  if (!swing || swing.side === 'both') {
    // Sliding and swing doors are shown closed: two leaves that meet, or overlap a little.
    const middle = mix(a, b, 0.5);
    if (width > 1.3) for (const [from, to] of [[inside[0], middle], [middle, inside[1]]] as const) leaf(mesh, from, to, height);
    else leaf(mesh, inside[0], inside[1], height);
    return;
  }
  const sign = swing.side === 'left' ? 1 : -1;
  const open = (hinge: Point, length: number) => { leaf(mesh, hinge, [hinge[0] - uy * sign * length, hinge[1] + ux * sign * length], height); };
  const clear = width - 2 * FRAME_M;
  if (swing.hinge !== 'end') open(inside[0], swing.hinge === 'both' ? clear / 2 : clear);
  if (swing.hinge !== 'start') open(inside[1], swing.hinge === 'both' ? clear / 2 : clear);
};

const windowParts = (mesh: MeshBuilder, glass: MeshBuilder, { spanM: [a, b] }: Opening, thickness: number, sill: number, top: number) => {
  const width = lengthOf([a, b]);
  const depth = Math.min(0.09, thickness);
  if (sill > 0) mesh.solid([band([a, b], thickness)], 0, sill, 'wall', 'sill');
  if (sill > SKIRTING_M.height) mesh.solid([band([a, b], thickness + 2 * SKIRTING_M.depth)], 0, SKIRTING_M.height, 'skirting');
  mesh.solid([band([a, b], depth)], sill, sill + FRAME_M, 'frame').solid([band([a, b], depth)], top - FRAME_M, top, 'frame');
  const panes = Math.max(1, Math.ceil(width / PANE_M));
  for (let i = 0; i <= panes; i += 1) {
    const half = FRAME_M / 2 / width;
    const t = Math.min(1 - half, Math.max(half, i / panes));
    mesh.solid([band([mix(a, b, t - half), mix(a, b, t + half)], depth)], sill + FRAME_M, top - FRAME_M, 'frame');
  }
  glass.prism([band([a, b], 0.02)], sill + FRAME_M, top - FRAME_M, 'glass');
};

/** Everything a picture of the plan shows, as triangles. Large plans have thousands of parts, so each group is one mesh. */
export const planMeshes = (plan: FloorPlan): PlanMeshes => {
  const [floors, structure, items, glass, lintels] = [new MeshBuilder(), new MeshBuilder(), new MeshBuilder(), new MeshBuilder(), new MeshBuilder()];
  const looks = floorLooks(plan);
  const [spaces, walls, columns, openings] = [shown(plan.spaces), shown(plan.walls), shown(plan.columns), shown(plan.openings)];
  const floorOf = (id: string): Surface | null => { const own = looks.get(id); return own ? `floor-${own.finish}` : null; };
  const region = (s: FloorPlan['spaces'][number]): Region => [s.outlineM, ...s.holesM ?? []];
  /** Where an edge of a floor needs no lining of its own. */
  const covered = new Shapes();

  for (const s of spaces) {
    floors.flat(region(s), 0, floorOf(s.id) ?? 'floor-vinyl');
    covered.add(region(s));
  }
  for (const c of columns) {
    structure.solid([c.outlineM], 0, Math.min(CUT_M, c.heightM.value), 'column', 'wall-top');
    covered.add([c.outlineM]);
  }
  const byWall = new Map<string, Opening[]>();
  for (const o of openings) byWall.set(o.wallId, [...byWall.get(o.wallId) ?? [], o]);
  for (const w of walls) {
    const { axisM: axis, thicknessM: { value: thickness } } = w;
    const [length, height] = [lengthOf(axis), Math.min(CUT_M, w.heightM.value)];
    if (length === 0) continue;
    covered.add([band(axis, thickness + 0.04)]);
    const along = ([x, y]: Point) => ((x - axis[0][0]) * (axis[1][0] - axis[0][0]) + (y - axis[0][1]) * (axis[1][1] - axis[0][1])) / length ** 2;
    const gaps = (byWall.get(w.id) ?? []).map((o) => ({ o, from: Math.min(along(o.spanM[0]), along(o.spanM[1])), to: Math.max(along(o.spanM[0]), along(o.spanM[1])) })).sort((p, q) => p.from - q.from);
    let from = 0;
    for (const gap of [...gaps, { o: null, from: 1, to: 1 }]) {
      if ((gap.from - from) * length > 0.001) {
        // Pieces reach a little into each other, or the dark inside of the wall would shine through the joint.
        const piece: Segment = [mix(...axis, from - OVERLAP_M / length), mix(...axis, gap.from + OVERLAP_M / length)];
        structure.solid([band(piece, thickness)], 0, height, 'wall', 'wall-top').solid([band(piece, thickness + 2 * SKIRTING_M.depth)], 0, SKIRTING_M.height, 'skirting');
      }
      from = Math.max(from, gap.to);
      if (!gap.o) continue;
      const { o } = gap;
      const place = band(o.spanM, thickness);
      covered.add([band(o.spanM, thickness + 0.04)]);
      const floor = o.joins.map(floorOf).find((f) => f !== null);
      if (o.kind !== 'window') floors.flat([place], 0, floor ?? 'floor-concrete');
      const [sill, top] = [o.sillHeightM.value, Math.min(height, o.sillHeightM.value + o.heightM.value)];
      if (o.kind === 'window') windowParts(structure, glass, o, thickness, sill, top);
      if (o.kind !== 'open' && height - top > 0.01) lintels.solid([place], top, height, 'wall', 'wall-top');
      if (o.kind === 'open' || o.kind === 'window') continue;
      const width = lengthOf(o.spanM);
      for (const [p, q] of [[0, FRAME_M / width], [1 - FRAME_M / width, 1]] as const) structure.solid([band([mix(...o.spanM, p), mix(...o.spanM, q)], thickness + 0.02)], 0, top, 'frame');
      if (o.kind === 'door') doorLeaves(structure, o, top - 0.03);
      else structure.solid([band(o.spanM, 0.06)], 0, top, 'shutter');
    }
  }
  for (const v of shown(plan.virtualBoundaries)) for (const [i, b] of v.lineM.slice(1).entries()) covered.add([band([v.lineM[i] ?? b, b], 0.12)]);

  // Curved walls and other edges without a wall of their own get a thin one, or the floor would end in the air.
  for (const s of spaces) {
    for (const ring of region(s)) {
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length] ?? a;
        const length = lengthOf([a, b]);
        if (length < 0.005) continue;
        const normal: Point = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        const middle = mix(a, b, 0.5);
        const out = contains(region(s), [middle[0] + normal[0] * 0.004, middle[1] + normal[1] * 0.004]) ? -1 : 1;
        const beside = ([x, y]: Point, d: number): Point => [x + normal[0] * out * d, y + normal[1] * out * d];
        for (const [p, q] of stretches([a, b], (at) => !covered.has(beside(at, 0.03)))) {
          if ((q - p) * length < 0.15 && q - p < 1) continue;
          structure.solid([band([beside(mix(a, b, p), LINING_M / 2), beside(mix(a, b, q), LINING_M / 2)], LINING_M)], 0, CUT_M, 'wall', 'wall-top');
        }
      }
    }
  }

  const shapes = new Map(plan.shapes?.map((s) => [s.definitionId, s]));
  const models = new Map<string, ReturnType<typeof itemModel>>();
  const zones = new Map<string, { readonly outline: Point[] }[]>();
  for (const item of shown(plan.items)) {
    const use = looks.get(item.spaceId)?.use;
    // Rooms nobody described stay empty: they are not what the picture is about.
    if (use === undefined || use === 'unused') continue;
    const shape = shapes.get(item.definitionId);
    const store = use === 'storage';
    const key = `${item.category} ${store ? 'store ' : ''}${shape ? item.definitionId : `${String(item.widthM)} ${String(item.depthM)}`}`;
    const model = models.get(key) ?? itemModel(item.category, shape ?? item, store);
    models.set(key, model);
    const angle = (item.rotationDeg * Math.PI) / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [sx, sy] = [item.widthM / (shape?.widthM ?? item.widthM), (item.depthM / (shape?.depthM ?? item.depthM)) * (item.mirrored ? -1 : 1)];
    const to = ([x, y]: Point): Point => [item.positionM[0] + x * sx * c - y * sy * s, item.positionM[1] + x * sx * s + y * sy * c];
    const rise = Math.min(CUT_M - 0.05, item.heightM.value) / model.heightM;
    const light = use === 'rest' || use === 'lobby' || use === 'exhibition';
    const surfaceOf = ({ surface }: Solid): Surface => {
      if (light && surface === 'seat') return 'seat-light';
      if (light && surface === 'seat-seam') return 'seat-light-seam';
      return surface;
    };
    for (const solid of model.solids) {
      const surface = surfaceOf(solid);
      items.prism([solid.outline.map(to)], item.positionM[2] + solid.fromM * rise, item.positionM[2] + solid.toM * rise, surface, surface, surface.startsWith('leaf') || surface.endsWith('seam') ? 0 : EDGE_M);
    }
    if (use === 'production' && item.category === 'equipment' && item.widthM * item.depthM >= SAFETY_M.fromM2) {
      const [w, d] = [item.widthM / 2 + SAFETY_M.distance, item.depthM / 2 + SAFETY_M.distance];
      const outline = ([[-w, -d], [w, -d], [w, d], [-w, d]] as const).map(([x, y]): Point => [item.positionM[0] + x * c - y * s, item.positionM[1] + x * s + y * c]);
      zones.set(item.spaceId, [...zones.get(item.spaceId) ?? [], { outline }]);
    }
  }

  // Safety lines around machines. Where the areas of two machines meet, one line runs around both.
  for (const s of spaces) {
    const own = zones.get(s.id) ?? [];
    for (const zone of own) {
      for (const [i, a] of zone.outline.entries()) {
        const line: Segment = [a, zone.outline[(i + 1) % 4] ?? a];
        const free = (p: Point) => own.every((o) => o === zone || !contains([o.outline], p))
          && ([[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const).every(([dx, dy]) => contains(region(s), [p[0] + dx, p[1] + dy]));
        for (const [p, q] of stretches(line, free)) floors.flat([band([mix(...line, p), mix(...line, q)], SAFETY_M.width)], 0.004, 'safety');
      }
    }
  }
  return { floors: floors.build(), structure: structure.build(), items: items.build(), glass: glass.build(), lintels: lintels.build(), looks };
};
