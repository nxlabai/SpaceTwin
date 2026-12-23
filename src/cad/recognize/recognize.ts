import type { Point } from '../../core/geometry.ts';
import { perimeterM } from '../../core/geometry.ts';
import { usualHeight } from '../../core/item-model.ts';
import { OUTDOOR, floorPlanSchema } from '../../core/schema/index.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import { SCHEMA_VERSION } from '../../core/version.ts';
import { clean } from '../clean.ts';
import type { CadDrawing } from '../drawing.ts';
import { flatten, sourcePath } from '../flatten.ts';
import type { FlatDrawing } from '../flatten.ts';
import type { Profile } from '../profile/profile.ts';
import { findBoundaries } from './boundaries.ts';
import { Source } from './classify.ts';
import { Grid } from './grid.ts';
import type { Regions } from './grid.ts';
import { findColumns, findItems } from './items.ts';
import { cutAt, findNecks } from './necks.ts';
import { findOpenings } from './openings.ts';
import type { Closing } from './openings.ts';
import { outlineOf } from './outline.ts';
import type { Outline } from './outline.ts';
import { Groups, SegmentIndex, boxOf, distance, grow, lengthOf, segment, segmentPoints } from './segments.ts';
import type { Segment } from './segments.ts';
import { findTags } from './tags.ts';
import type { RoomTag } from './tags.ts';
import { across, along, cornersOf, fillCorners, findWalls, joinedAcross, place, thicknessOf } from './walls.ts';

export type ReviewCode =
  /** A named room is open to the outside. `metres` is the width of the opening. */
  | 'leak'
  /** Two named rooms were divided at a narrow place without a door. */
  | 'divided'
  /** Several room tags in one space that no narrow place divides. */
  | 'shared-space'
  | 'unnamed-space'
  | 'tag-without-space'
  | 'duplicate-number'
  /** The outline is only as exact as the raster. */
  | 'rough-outline'
  | 'door-without-wall'
  /** Both sides of the opening are the same space, or a side is unknown. */
  | 'opening-without-two-spaces'
  | 'item-without-space';

/** Something the user should look at. */
export interface ReviewItem {
  readonly code: ReviewCode;
  readonly at: Point;
  /** Id in the plan. */
  readonly target?: string;
  readonly text?: string;
  readonly metres?: number;
}

/** How well a space covers an area the designer outlined. */
export interface BoundaryMatch {
  readonly outlineM: readonly Point[];
  readonly areaM2: number;
  /** Free floor inside the outline, also outside of every space. */
  readonly freeM2: number;
  readonly at: Point;
  readonly spaceId: string | null;
  /** Agreement of the free floor, 0 to 1. */
  readonly f1: number;
}

export interface Recognition {
  readonly plan: FloorPlan;
  readonly review: readonly ReviewItem[];
  readonly boundaries: readonly BoundaryMatch[];
  /** What the drawing says about its rooms. Names the parts when a space is divided later. */
  readonly tags: readonly RoomTag[];
  /** The drawing with a meaning for each shape. */
  readonly source: Source;
  readonly counts: {
    readonly tags: number;
    readonly singleLineWalls: number;
    /** Wall lines that stopped short of each other and were joined. */
    readonly closedGaps: number;
    readonly smallAreas: number;
    readonly shapesWithoutCategory: number;
  };
}

export interface RecognizeOptions {
  readonly profile: Profile;
  readonly source: NonNullable<FloorPlan['source']>;
  readonly level?: { readonly id: string; readonly name: string; readonly elevationM: number };
  /** Raster step. Only the search uses it; areas follow the drawn lines. */
  readonly cellM?: number;
  /** Origin of the plan in drawing metres. Given for a revised drawing, so that places keep their coordinates. */
  readonly originM?: Point;
  /** Called before each part of the work. */
  readonly onStage?: (stage: Stage) => void;
}
export type Stage = 'walls' | 'spaces' | 'outlines';

const DEFECT_M = 1e-5;
/** Free-standing objects smaller than this do not become holes in a room. */
const MIN_HOLE_M2 = 0.02;
/** Closed strips narrower than this are cavities between walls, not rooms. */
const MIN_ROOM_WIDTH_M = 0.3;
const MAX_ROUNDS = 8;
/** Where to look for the spaces on both sides of an opening, measured from the faces of its wall. */
const BESIDE_STEPS_M = [0.12, 0.3, 0.5];

const round = (v: number): number => Math.round(v * 1e6) / 1e6;
const at = ([x, y]: Point): [number, number] => [round(x), round(y)];
const assumed = <T>(value: T, rule: string) => ({ basis: 'assumed' as const, value, rule });
const middleOf = (s: Segment): Point => [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2];

/** Wall lines that end just before another line are taken up to it. */
const bridges = (walls: readonly Segment[], index: SegmentIndex, snap: number): Segment[] => walls.flatMap((s) => {
  const ends: readonly [Point, Point] = [[s.x1, s.y1], [s.x2, s.y2]];
  return ends.flatMap((p, i): Segment[] => {
    if (index.nearest(p, 0.002, (o) => o !== s)) return [];
    const [q] = ends.filter((_, k) => k !== i);
    // What lies ahead comes first: a short stub is closer to its own other end than to the wall it should meet.
    const ahead = q && index.nearest(p, snap, (o, [x, y]) => o !== s && (x - p[0]) * (p[0] - q[0]) + (y - p[1]) * (p[1] - q[1]) > 0.5 * distance([x, y], p) * lengthOf(s));
    const nearest = ahead ?? index.nearest(p, snap, (o) => o !== s);
    return nearest ? [segment(p, nearest.at)] : [];
  });
});

/** Floor plan of a drawing. Everything found has the status `auto` until the user confirms it. */
export const recognize = (drawing: CadDrawing, options: RecognizeOptions, flat: FlatDrawing = flatten(drawing)): Recognition => {
  const { profile } = options;
  const level = options.level ?? { id: 'L01', name: '1층', elevationM: 0 };
  const cell = options.cellM ?? 0.02;
  const unit = drawing.metresPerUnit ?? 0.001;
  const source = new Source(drawing, flat, clean(flat, DEFECT_M / unit), profile);
  const drawn = segmentPoints(source.segments('wall'));
  if (options.originM) source.origin = options.originM;
  else if (drawn.length > 0) source.origin = [Math.floor(boxOf(drawn)[0]), Math.floor(boxOf(drawn)[1])];
  const review: ReviewItem[] = [];
  const pathOf = (shape: number) => sourcePath(flat, flat.shapePlacement[shape] ?? -1, source.entity(shape)?.handle ?? '');

  // Walls, columns and openings.
  options.onStage?.('walls');
  const walls = source.segments('wall');
  const columns = findColumns(source);
  const columnLines = columns.flatMap((c) => c.outline.map((p, i) => segment(p, c.outline[(i + 1) % c.outline.length] ?? p, c.shapes[0])));
  const glass = source.segments('window', 'shutter');
  const pieces = findWalls(walls, profile.limitsM);
  const { closings, unplaced } = findOpenings({
    pieces,
    solid: new SegmentIndex([...walls, ...columnLines]),
    barriers: new SegmentIndex([...walls, ...columnLines, ...glass]),
    leaves: source.leaves(),
    lines: { door: new SegmentIndex(source.segments('door')), window: new SegmentIndex(source.segments('window')), shutter: new SegmentIndex(source.segments('shutter')) },
  }, profile.limitsM);
  for (const leaf of unplaced) review.push({ code: 'door-without-wall', at: at(leaf.hinge), metres: round(leaf.width) });

  const bodies = pieces.filter((p) => thicknessOf(p) > 0).map((p) => cornersOf(p, p.from, p.to));
  const closed = closings.map((c) => (c.high > c.low ? cornersOf(c, c.from, c.to) : [place(c.axis, c.from, c.low), place(c.axis, c.to, c.low)]));
  const outlines = [...bodies, ...closed];
  const edges = (list: readonly (readonly Point[])[]) => list.flatMap((o) => o.map((p, i) => segment(p, o[(i + 1) % o.length] ?? p)));
  const fixed = [...walls, ...columnLines, ...glass, ...edges(closed)];
  // The bodies of the walls are left out here: every wall end touches its own body.
  const gaps = bridges(walls, new SegmentIndex(fixed), profile.limitsM.snap);
  const barriers = [...fixed, ...edges(bodies), ...gaps];

  // Rooms. Named rooms that run into each other or outside are divided at their necks, then everything is searched again.
  options.onStage?.('spaces');
  const tags = findTags(source);
  const box = grow(boxOf(barriers.length > 0 ? segmentPoints(barriers) : [[0, 0]]), 1);
  const search = (cuts: readonly Segment[]): Regions => {
    const grid = new Grid(box, cell);
    for (const s of [...barriers, ...cuts]) grid.line([s.x1, s.y1], [s.x2, s.y2]);
    for (const o of [...outlines, ...columns.map((c) => c.outline)]) if (o.length > 2) grid.fill(o);
    return grid.regions();
  };
  const tagsByRegion = (regions: Regions) => {
    const map = new Map<number, RoomTag[]>();
    for (const tag of tags) {
      const label = regions.near(tag.at, 0.4);
      if (label !== null) map.set(label, [...map.get(label) ?? [], tag]);
    }
    return map;
  };
  const index = new SegmentIndex(barriers);
  const cuts: Segment[] = [];
  let regions = search([]);
  let named = tagsByRegion(regions);
  // Regions that no cut has changed do not need another look.
  const settled = new Set<string>();
  for (let n = 0; n < MAX_ROUNDS; n += 1) {
    const before = cuts.length;
    for (const [label, list] of named) {
      const leaking = regions.outside.has(label);
      if (list.length < 2 && !leaking) continue;
      const key = `${String(tags.indexOf(list[0] as RoomTag))} ${String(list.length)} ${regions.areaM2(label).toFixed(5)}`;
      if (settled.has(key)) continue;
      settled.add(key);
      for (const neck of findNecks(regions, label, list.map((t) => t.at))) {
        if (neck.widthM > profile.limitsM.neck + 2 * cell) continue;
        const line = cutAt(neck, index);
        if (!line || distance([line.x1, line.y1], [line.x2, line.y2]) > profile.limitsM.neck) continue;
        cuts.push(line);
      }
    }
    if (cuts.length === before) break;
    regions = search(cuts);
    named = tagsByRegion(regions);
  }

  // Outlines on the drawn lines.
  options.onStage?.('outlines');
  const lines = new SegmentIndex([...barriers, ...cuts]);
  interface Found { readonly label: number; readonly outline: Outline; readonly tags: readonly RoomTag[]; readonly centre: Point }
  const found: Found[] = [];
  let smallAreas = 0;
  /** Regions with a door or another opening to walk through. */
  const reachable = new Set(closings.filter((c) => c.kind === 'door' || c.kind === 'shutter').flatMap((c) => {
    const middle = (c.from + c.to) / 2;
    return [c.low - 0.12, c.high + 0.12].map((offset) => regions.near(place(c.axis, middle, offset), 0.1));
  }));
  for (let label = 0; label < regions.count; label += 1) {
    const own = named.get(label) ?? [];
    const area = regions.areaM2(label);
    if (regions.outside.has(label) || area < 0.05) continue;
    const contours = regions.contours(label);
    const width = (2 * area) / contours.reduce((sum, c) => sum + perimeterM(c) * cell, 0);
    if (own.length === 0 && (area < profile.minSpaceM2 || width < MIN_ROOM_WIDTH_M || (area < profile.maxCavityM2 && !reachable.has(label)))) {
      smallAreas += 1;
      continue;
    }
    const outline = outlineOf(contours, regions.grid, lines, MIN_HOLE_M2);
    if (!outline) continue;
    const widest = regions.runs(label).reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
    found.push({ label, outline, tags: own, centre: [regions.grid.x0 + ((widest.from + widest.to) / 2) * cell, regions.grid.y0 + (widest.row + 0.5) * cell] });
  }
  found.sort((a, b) => Math.round(b.centre[1]) - Math.round(a.centre[1]) || a.centre[0] - b.centre[0]);

  const idOf = new Map<number, string>();
  const spaces: FloorPlan['spaces'] = [];
  const numbers = new Set<string>();
  let serial = 0;
  for (const f of found) {
    const [tag] = f.tags;
    // Labels without a number, such as those of shafts and marked areas, do not take the number away from the room they are in.
    const numbered = f.tags.filter((t) => t.number !== undefined);
    const single = f.tags.length === 1 ? tag : numbered.length === 1 ? numbered[0] : undefined;
    const part = single?.number?.replace(/[^A-Za-z0-9_-]/g, '-');
    const repeated = single?.number !== undefined && numbers.has(single.number);
    const id = part && !repeated && !spaces.some((s) => s.id === `${level.id}-${part}`) ? `${level.id}-${part}` : `${level.id}-S${String(serial += 1).padStart(3, '0')}`;
    if (single?.number !== undefined) numbers.add(single.number);
    idOf.set(f.label, id);
    const names = f.tags.flatMap((t) => t.name ?? t.number ?? []);
    const ceiling = single?.ceilingHeightM;
    spaces.push({
      id, status: 'auto', ...(single ?? tag ? { sourceRef: [...(single ?? tag)?.sourceRef ?? []] } : {}),
      ...(single?.number !== undefined && !repeated ? { number: single.number } : {}),
      name: { ko: single?.name ?? (names.join(' · ') || `공간 ${id.slice(level.id.length + 1)}`), ...(single?.nameEn ? { en: single.nameEn } : {}) },
      spaceType: 'unspecified',
      outlineM: f.outline.outline.map(at),
      ...(f.outline.holes.length > 0 ? { holesM: f.outline.holes.map((h) => h.map(at)) } : {}),
      ...(single?.statedAreaM2 !== undefined ? { statedAreaM2: single.statedAreaM2 } : {}),
      ceilingHeightM: ceiling ? { basis: 'cad', value: ceiling.value, sourceRef: [...ceiling.sourceRef] } : assumed(profile.assumed.ceilingHeightM, `profile ${profile.id}: ceilingHeightM`),
      floorFinish: assumed(profile.assumed.floorFinish, `profile ${profile.id}: floorFinish`),
    });
    const where = { at: at(f.centre), target: id };
    if (repeated) review.push({ code: 'duplicate-number', ...where, text: single.number ?? '' });
    if (f.tags.length === 0) review.push({ code: 'unnamed-space', ...where });
    if (f.tags.length > 1) review.push({ code: 'shared-space', ...where, text: names.join(' · ') });
    if (!f.outline.exact) review.push({ code: 'rough-outline', ...where });
  }
  for (const tag of tags) {
    const label = regions.near(tag.at, 0.4);
    const text = [tag.number, tag.name].filter(Boolean).join(' ');
    if (label !== null && regions.outside.has(label)) review.push({ code: 'leak', at: at(tag.at), text });
    else if (label === null || !idOf.has(label)) review.push({ code: 'tag-without-space', at: at(tag.at), text });
  }

  /** Space on one side of a line, looking a little beyond it. */
  const beside = (points: readonly Point[]): string | null => {
    for (const p of points) {
      const label = regions.near(p, 0.1);
      if (label !== null && regions.outside.has(label)) return OUTDOOR;
      if (label !== null && idOf.has(label)) return idOf.get(label) ?? null;
    }
    return null;
  };

  // Pieces on both sides of an opening are one wall.
  const parts = [...pieces.map((p) => ({ ...p, cut: false })), ...closings.map((c) => ({ ...c, cut: true, shapes: c.shapes }))];
  const groups = new Groups(parts.length);
  closings.forEach((c, i) => {
    for (const k of c.pieces) {
      const p = pieces[k];
      if (p && Math.abs(p.low - c.low) < 0.02 && Math.abs(p.high - c.high) < 0.02) groups.join(k, pieces.length + i);
    }
  });
  for (const [i, k] of joinedAcross(parts, profile.limitsM)) groups.join(i, k);
  const wallPlans: FloorPlan['walls'] = [];
  const openings: FloorPlan['openings'] = [];
  const height = (value: number, name: string) => assumed(value, `profile ${profile.id}: ${name}`);
  const sizes = flat.texts.flatMap((t) => {
    const m = new RegExp(profile.labels.openingSize, 'iu').exec(t.text);
    const [w, h] = [m?.[1], m?.[2]].map((v) => Number((v ?? '').replaceAll(',', '')) / 1000);
    return m && w && h ? [{ w, h, at: source.point(t.x, t.y), path: sourcePath(flat, t.placement, t.handle) }] : [];
  });
  let singleLineWalls = 0;
  const addOpening = (c: Closing, wallId: string) => {
    if (c.kind === null) return;
    const middle = (c.low + c.high) / 2;
    const [a, b] = [place(c.axis, c.from, middle), place(c.axis, c.to, middle)];
    // A lining or a kerb can stand in front of the wall. Look past it.
    const look = (face: number, sign: 1 | -1) => beside(BESIDE_STEPS_M.flatMap((d) => [0.5, 0.25, 0.75].map((t) => place(c.axis, c.from + (c.to - c.from) * t, face + sign * d))));
    const [left, right] = [look(c.high, 1), look(c.low, -1)];
    if (!left || !right || left === right) {
      review.push({ code: 'opening-without-two-spaces', at: at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), metres: round(c.to - c.from) });
      return;
    }
    const centre: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    // A size beside the opening counts only when its width agrees.
    const size = sizes.filter((s) => distance(s.at, centre) < 1.5 && Math.abs(s.w - (c.to - c.from)) < 0.15 * s.w).sort((p, q) => distance(p.at, centre) - distance(q.at, centre))[0];
    const door = c.kind !== 'window';
    const hinges = new Set(c.leaves.map((l) => (along(c.axis, l.hinge) - c.from < c.to - along(c.axis, l.hinge) ? 'start' as const : 'end' as const)));
    const sides = new Set(c.leaves.flatMap((l) => {
      const swung = l.ends.map((e) => across(c.axis, e) - middle).sort((p, q) => Math.abs(q) - Math.abs(p))[0] ?? 0;
      return l.ends.length === 1 ? ['left' as const, 'right' as const] : [swung > 0 ? 'left' as const : 'right' as const];
    }));
    const [hinge, side] = [[...hinges], [...sides]];
    openings.push({
      id: `D${String(openings.length + 1).padStart(4, '0')}`, status: 'auto', ...(c.shapes[0] !== undefined ? { sourceRef: pathOf(c.shapes[0]) } : {}),
      kind: c.kind, wallId, joins: [left, right], spanM: [at(a), at(b)],
      heightM: size ? { basis: 'cad', value: size.h, sourceRef: size.path } : height(door ? profile.assumed.doorHeightM : profile.assumed.windowHeightM, door ? 'doorHeightM' : 'windowHeightM'),
      sillHeightM: door ? height(0, 'door without sill') : height(profile.assumed.windowSillM, 'windowSillM'),
      ...(hinge[0] && side[0] ? { swing: { hinge: hinge.length > 1 ? 'both' : hinge[0], side: side.length > 1 ? 'both' : side[0] } } : {}),
    });
  };
  const whole = fillCorners(groups.lists().flatMap((list) => {
    const own = list.flatMap((i) => parts[i] ?? []);
    const main = own.filter((p) => !p.cut).sort((a, b) => (b.to - b.from) - (a.to - a.from))[0] ?? own[0];
    if (!main || (main.cut && !('kind' in main && main.kind !== null))) return [];
    return [{ list, main, axis: main.axis, low: main.low, high: main.high, from: Math.min(...own.map((p) => p.from)), to: Math.max(...own.map((p) => p.to)) }];
  }), profile.limitsM);
  for (const { list, main, from, to } of whole) {
    const middle = (main.low + main.high) / 2;
    const id = `W${String(wallPlans.length + 1).padStart(4, '0')}`;
    const face = main.shapes[0] ?? -1;
    if (main.high === main.low) singleLineWalls += 1;
    wallPlans.push({
      id, status: 'auto', ...(face >= 0 ? { sourceRef: pathOf(face) } : {}),
      axisM: [at(place(main.axis, from, middle)), at(place(main.axis, to, middle))],
      thicknessM: main.high > main.low && face >= 0
        ? { basis: 'cad', value: round(main.high - main.low), sourceRef: pathOf(face) }
        : assumed(profile.assumed.wallThicknessM, 'only one line is drawn'),
      heightM: height(profile.assumed.ceilingHeightM, 'ceilingHeightM'),
      wallType: 'unspecified', finish: assumed(profile.assumed.wallFinish, `profile ${profile.id}: wallFinish`),
    });
    for (const i of list) {
      const c = closings[i - pieces.length];
      if (c) addOpening(c, id);
    }
  }

  const virtualBoundaries: FloorPlan['virtualBoundaries'] = [];
  for (const line of cuts) {
    const [mid, length] = [middleOf(line), distance([line.x1, line.y1], [line.x2, line.y2])];
    const [nx, ny] = [(-(line.y2 - line.y1) / length) * 0.12, ((line.x2 - line.x1) / length) * 0.12];
    const [left, right] = [beside([[mid[0] + nx, mid[1] + ny]]), beside([[mid[0] - nx, mid[1] - ny]])];
    // A later cut can make an earlier one unnecessary. Cuts as narrow as a drawing error are repairs, not boundaries.
    if (!left || !right || left === right || length <= profile.limitsM.snap) continue;
    const id = `V${String(virtualBoundaries.length + 1).padStart(4, '0')}`;
    virtualBoundaries.push({ id, status: 'auto', lineM: [at([line.x1, line.y1]), at([line.x2, line.y2])], joins: [left, right] });
    review.push({ code: left === OUTDOOR || right === OUTDOOR ? 'leak' : 'divided', at: at(mid), target: id, metres: round(length) });
  }

  const items: FloorPlan['items'] = [];
  const placedItems = findItems(source);
  for (const item of placedItems.items) {
    const spaceId = beside([item.centre]);
    if (spaceId === null || spaceId === OUTDOOR) {
      review.push({ code: 'item-without-space', at: at(item.centre), text: item.definitionId });
      continue;
    }
    items.push({
      id: `I${String(items.length + 1).padStart(5, '0')}`, status: 'auto', sourceRef: [...item.sourceRef], category: item.category, definitionId: item.definitionId, spaceId,
      positionM: [...at(item.centre), 0], rotationDeg: round(item.rotationDeg), mirrored: item.mirrored, widthM: round(item.widthM), depthM: round(item.depthM),
      heightM: usualHeight(item.category, placedItems.shapes.get(item.definitionId)) ?? height(profile.assumed.itemHeightM[item.category], `itemHeightM.${item.category}`),
    });
  }
  const placed = new Set(items.map((i) => i.definitionId));
  const shapes = [...placedItems.shapes.values()].filter((s) => placed.has(s.definitionId));

  const plan = floorPlanSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    id: `plan-${level.id}`,
    source: options.source,
    transform: { metresPerUnit: unit, originM: [...source.origin], rotationDeg: 0 },
    level: { id: level.id, name: { ko: level.name }, elevationM: level.elevationM },
    spaces, walls: wallPlans,
    columns: columns.map((c, i) => ({
      id: `C${String(i + 1).padStart(4, '0')}`, status: 'auto', sourceRef: pathOf(c.shapes[0] ?? 0), outlineM: c.outline.map(at), heightM: height(profile.assumed.ceilingHeightM, 'ceilingHeightM'), deducted: true,
    })),
    openings, virtualBoundaries, items, ...(shapes.length > 0 ? { shapes } : {}), sensors: [], edits: [],
  } satisfies FloorPlan);

  const boundaries = findBoundaries(source).map(({ corners, areaM2, centre }): BoundaryMatch => {
    const shares = regions.within(corners);
    const free = [...shares.values()].reduce((a, b) => a + b, 0);
    const best = [...shares].map(([label, shared]) => ({ label, f1: (2 * shared) / (free + regions.areaM2(label)) })).filter((s) => !regions.outside.has(s.label)).sort((a, b) => b.f1 - a.f1)[0];
    return { outlineM: corners.map(at), areaM2, freeM2: free, at: at(centre), spaceId: best ? idOf.get(best.label) ?? null : null, f1: best?.f1 ?? 0 };
  });

  return {
    plan, review, boundaries, tags, source,
    counts: { tags: tags.length, singleLineWalls, closedGaps: gaps.length + cuts.filter((c) => lengthOf(c) <= profile.limitsM.snap).length, smallAreas, shapesWithoutCategory: source.shapes.filter((c) => c === null).length },
  };
};
