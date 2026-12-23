import { contains } from '../core/geometry.ts';
import type { Point, Region } from '../core/geometry.ts';
import { itemModel, mountM } from '../core/item-model.ts';
import type { Solid } from '../core/item-model.ts';
import type { FloorPlan } from '../core/schema/index.ts';
import { floorLooks, roomFinish, wallFinish } from './finishes.ts';
import type { FloorLook, Use, WallFinish } from './finishes.ts';
import { band } from './footprint.ts';
import { glowsOf } from './lamps.ts';
import type { Glow } from './lamps.ts';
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
/** Thickness of what covers the walls of a room. The skirting stands out a little further. */
const COVER_M = 0.008;
const SAMPLE_M = 0.1;
const LINING_M = 0.1;
/** Rooms for guests and for living have lighter seats than offices, as in the reference picture. */
const LIGHT_SEATS: ReadonlySet<Use> = new Set<Use>(['rest', 'lobby', 'exhibition', 'living', 'kitchen', 'bedroom']);
/** Lamps hang under the ceiling, which may be higher than what is drawn. */
const LAMP_TOP_M = CUT_M - 0.05;
/** Lines on the floor around machines of at least this size. */
const SAFETY_M = { distance: 0.5, width: 0.08, fromM2: 3 } as const;

type Segment = readonly [Point, Point];
type Opening = FloorPlan['openings'][number];
/** Where a wall has nothing to cover, or only above and below. `reachM`: how far the inner face may be from the line. */
interface Break { readonly line: Segment; readonly reachM: number; readonly opening: Opening | null }

export interface PlanMeshes {
  /** Level floors, without what stands on them. */
  readonly floors: Mesh;
  /** Walls, columns, doors and frames. Each part is closed all around. */
  readonly structure: Mesh;
  readonly items: Mesh;
  readonly glass: Mesh;
  /** Wall over doors and windows. A view from above leaves it out, so that openings show as gaps. */
  readonly lintels: Mesh;
  /** Lamps under the ceiling. They throw no shadow, because the light from above is only there to show the plan. */
  readonly lamps: Mesh;
  readonly glows: readonly Glow[];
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

/** Whether the boxes around two lines come within `reach` of each other. */
const meet = (a: readonly Point[], b: readonly Point[], reach: number): boolean => [0, 1].every((k) => {
  const [p, q] = [a.map((c) => c[k] ?? 0), b.map((c) => c[k] ?? 0)];
  return Math.min(...p) <= Math.max(...q) + reach && Math.min(...q) <= Math.max(...p) + reach;
});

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

const surfaceOfWall = (finish: WallFinish): Surface => (finish === 'paint' ? 'wall' : finish === 'glass' ? 'frame' : `wall-${finish}`);

/** Glass between a sill and a head, in panes. Also a whole wall of glass. */
const windowParts = (mesh: MeshBuilder, glass: MeshBuilder, { spanM: [a, b] }: { readonly spanM: Segment }, thickness: number, sill: number, top: number) => {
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

/** What covers the walls of a room on its side, around doors and windows. */
const coverWalls = (mesh: MeshBuilder, lintels: MeshBuilder, region: Region, height: number, surface: Surface, breaks: readonly Break[]) => {
  for (const ring of region) {
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length] ?? a;
      const length = lengthOf([a, b]);
      if (length < 0.005) continue;
      const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const middle = mix(a, b, 0.5);
      const side = contains(region, [middle[0] - uy * 0.004, middle[1] + ux * 0.004]) ? 1 : -1;
      const on = (t: number): Point => [a[0] + ux * t - (uy * side * COVER_M) / 2, a[1] + uy * t + (ux * side * COVER_M) / 2];
      const gaps = breaks.flatMap(({ line, reachM, opening }) => {
        const [p, q] = line.map(([x, y]) => ({ along: (x - a[0]) * ux + (y - a[1]) * uy, across: Math.abs((x - a[0]) * -uy + (y - a[1]) * ux) }));
        if (!p || !q || Math.max(p.across, q.across) > reachM) return [];
        const [from, to] = [Math.max(0, Math.min(p.along, q.along)), Math.min(length, Math.max(p.along, q.along))];
        return to - from > 0.005 ? [{ from, to, opening }] : [];
      }).sort((p, q) => p.from - q.from);
      let from = 0;
      for (const gap of [...gaps, { from: length, to: length, opening: null }]) {
        if (gap.from - from > 0.005) mesh.solid([band([on(from), on(gap.from)], COVER_M)], 0, height, surface, 'wall-top');
        from = Math.max(from, gap.to);
        if (!gap.opening || gap.opening.kind === 'open') continue;
        const { kind, sillHeightM: { value: sill }, heightM } = gap.opening;
        const place = band([on(gap.from), on(gap.to)], COVER_M);
        if (kind === 'window' && sill > 0) mesh.solid([place], 0, Math.min(sill, height), surface, 'sill');
        const top = sill + heightM.value;
        if (height - top > 0.01) (kind === 'window' ? mesh : lintels).solid([place], top, height, surface, 'wall-top');
      }
    }
  }
};

/** Everything a picture of the plan shows, as triangles. Large plans have thousands of parts, so each group is one mesh. */
export const planMeshes = (plan: FloorPlan): PlanMeshes => {
  const [floors, structure, items, glass, lintels, lamps] = [new MeshBuilder(), new MeshBuilder(), new MeshBuilder(), new MeshBuilder(), new MeshBuilder(), new MeshBuilder()];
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
    const finish = wallFinish(w);
    const surface = surfaceOfWall(finish);
    covered.add([band(axis, thickness + 0.04)]);
    const along = ([x, y]: Point) => ((x - axis[0][0]) * (axis[1][0] - axis[0][0]) + (y - axis[0][1]) * (axis[1][1] - axis[0][1])) / length ** 2;
    const gaps = (byWall.get(w.id) ?? []).map((o) => ({ o, from: Math.min(along(o.spanM[0]), along(o.spanM[1])), to: Math.max(along(o.spanM[0]), along(o.spanM[1])) })).sort((p, q) => p.from - q.from);
    let from = 0;
    for (const gap of [...gaps, { o: null, from: 1, to: 1 }]) {
      if ((gap.from - from) * length > 0.001) {
        // Pieces reach a little into each other, or the dark inside of the wall would shine through the joint.
        const piece: Segment = [mix(...axis, from - OVERLAP_M / length), mix(...axis, gap.from + OVERLAP_M / length)];
        if (finish === 'glass') windowParts(structure, glass, { spanM: piece }, thickness, 0, height);
        else structure.solid([band(piece, thickness)], 0, height, surface, 'wall-top').solid([band(piece, thickness + 2 * SKIRTING_M.depth)], 0, SKIRTING_M.height, 'skirting');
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
      if (o.kind !== 'open' && height - top > 0.01) lintels.solid([place], top, height, surface, 'wall-top');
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

  const breaks = (): Break[] => {
    const thick = new Map(walls.map((w) => [w.id, w.thicknessM.value]));
    return [
      ...openings.map((o) => ({ line: o.spanM, reachM: (thick.get(o.wallId) ?? 0.1) / 2 + 0.03, opening: o })),
      ...walls.filter((w) => wallFinish(w) === 'glass').map((w) => ({ line: w.axisM, reachM: w.thicknessM.value / 2 + 0.03, opening: null })),
      ...shown(plan.virtualBoundaries).flatMap((v) => v.lineM.slice(1).map((b, i) => ({ line: [v.lineM[i] ?? b, b] as const, reachM: 0.06, opening: null }))),
    ];
  };
  let found: Break[] | null = null;
  for (const s of spaces) {
    const finish = roomFinish(s);
    if (finish) coverWalls(structure, lintels, region(s), Math.min(CUT_M, s.ceilingHeightM.value), surfaceOfWall(finish), found ??= breaks());
  }

  const shapes = new Map(plan.shapes?.map((s) => [s.definitionId, s]));
  const models = new Map<string, ReturnType<typeof itemModel>>();
  const zones = new Map<string, { readonly outline: Point[] }[]>();
  const rooms = new Map(plan.spaces.map((s) => [s.id, s]));
  for (const item of shown(plan.items)) {
    const use = looks.get(item.spaceId)?.use;
    // Rooms nobody described stay empty: they are not what the picture is about. What the user put there is shown.
    if (use === undefined || (use === 'unused' && item.status === 'auto')) continue;
    const shape = shapes.get(item.definitionId);
    const store = use === 'storage';
    const key = `${item.category} ${item.model ?? ''} ${store ? 'store ' : ''}${shape ? item.definitionId : `${String(item.widthM)} ${String(item.depthM)}`}`;
    const model = models.get(key) ?? itemModel(item.category, shape ?? item, store, item.model);
    models.set(key, model);
    const angle = (item.rotationDeg * Math.PI) / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [sx, sy] = [item.widthM / (shape?.widthM ?? item.widthM), (item.depthM / (shape?.depthM ?? item.depthM)) * (item.mirrored ? -1 : 1)];
    const to = ([x, y]: Point): Point => [item.positionM[0] + x * sx * c - y * sy * s, item.positionM[1] + x * sx * s + y * sy * c];
    const rise = Math.min(CUT_M - 0.05, item.heightM.value) / model.heightM;
    const hangs = model.kind === 'lamp';
    const base = hangs ? Math.min(mountM(item, rooms.get(item.spaceId)), LAMP_TOP_M - item.heightM.value) : item.positionM[2];
    const parts = hangs ? lamps : items;
    const light = LIGHT_SEATS.has(use);
    const surfaceOf = ({ surface }: Solid): Surface => {
      if (light && surface === 'seat') return 'seat-light';
      if (light && surface === 'seat-seam') return 'seat-light-seam';
      return surface;
    };
    for (const solid of model.solids) {
      const surface = surfaceOf(solid);
      parts.prism([solid.outline.map(to)], base + solid.fromM * rise, base + solid.toM * rise, surface, surface, hangs || surface.startsWith('leaf') || surface.endsWith('seam') ? 0 : EDGE_M);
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
    if (own.length === 0) continue;
    const room = region(s);
    const edges = room.flatMap((ring) => ring.map((a, i): Segment => [a, ring[(i + 1) % ring.length] ?? a]));
    for (const zone of own) {
      const others = own.filter((o) => o !== zone && meet(o.outline, zone.outline, 0));
      for (const [i, a] of zone.outline.entries()) {
        const line: Segment = [a, zone.outline[(i + 1) % 4] ?? a];
        // Most lines run far from the walls, and then all of their points lie on the same side.
        const beside = edges.some((e) => meet(e, line, 0.21));
        if (!beside && !contains(room, a)) continue;
        const free = (p: Point) => others.every((o) => !contains([o.outline], p))
          && (!beside || ([[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const).every(([dx, dy]) => contains(room, [p[0] + dx, p[1] + dy])));
        for (const [p, q] of stretches(line, free)) floors.flat([band([mix(...line, p), mix(...line, q)], SAFETY_M.width)], 0.004, 'safety');
      }
    }
  }
  return { floors: floors.build(), structure: structure.build(), items: items.build(), glass: glass.build(), lintels: lintels.build(), lamps: lamps.build(), glows: glowsOf(plan), looks };
};
