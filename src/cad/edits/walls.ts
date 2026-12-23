import { areaWithHolesM2, contains, polygonAreaM2, sharedAreaM2 } from '../../core/geometry.ts';
import type { Point, Region } from '../../core/geometry.ts';
import { OUTDOOR, outlineIssues } from '../../core/outline.ts';
import type { EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { Groups, boxOf, distance, distanceTo, grow, lengthOf, nearestOn, segment } from '../recognize/segments.ts';
import { EditError, at, besides, middleOf, outlineOf, regionOf, shown, spaceAt, without } from './draft.ts';
import type { Draft } from './draft.ts';
import { overlay, ringsOf, widthOf } from './polygon.ts';
import type { Piece } from './polygon.ts';

/** Narrower than this is a strip beside a wall, not a room. */
export const MIN_WIDTH_M = 0.3;
export const MIN_AREA_M2 = 0.05;
const WALL_REACH_M = 0.6;

/** Where nothing tells how high a room is. */
const USUAL_CEILING_M = 2.7;

type Wall = FloorPlan['walls'][number];
type Line = readonly (readonly [Point, Point])[];
export const every = (inside: readonly boolean[]): boolean => inside.some(Boolean);
export const only = ([first, ...others]: readonly boolean[]): boolean => first === true && !others.some(Boolean);
export const pairs = (line: readonly Point[], closed = false): Line => (closed && line[0] ? [...line, line[0]] : line).slice(1).map((p, i) => [line[i] ?? p, p]);
export const areaOf = (region: Region): number => areaWithHolesM2(region[0] ?? [], region.slice(1));
/** Rectangle of a wall, longer by `beyond` at both ends and thicker by `wider` on both sides. */
export const bodyOf = ([a, b]: readonly [Point, Point], thickness: number, beyond = 0, wider = 0): Point[] => {
  const length = lengthOf(segment(a, b)) || 1;
  const [ux, uy, half] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, thickness / 2 + wider];
  const corner = (p: Point, along: number, across: number): Point => [p[0] + ux * along - uy * across, p[1] + uy * along + ux * across];
  return [corner(a, -beyond, -half), corner(b, beyond, -half), corner(b, beyond, half), corner(a, -beyond, half)];
};

/** Takes the ends of a line that lie inside a space on to its outline, and `beyond` past it. */
export const reach = (line: readonly Point[], spaces: readonly Space[], beyond: number): Point[] => {
  const extended = (end: Point, from: Point | undefined): Point => {
    if (!from) return end;
    const length = distance(end, from) || 1;
    const [ux, uy] = [(end[0] - from[0]) / length, (end[1] - from[1]) / length];
    const onward = (t: number): Point => [end[0] + ux * t, end[1] + uy * t];
    const touching = spaces.some((s) => outlineOf(regionOf(s), end) < 0.002);
    const space = touching ? undefined : spaces.find((s) => contains(regionOf(s), end));
    if (!space) return touching ? onward(beyond) : end;
    const hits = regionOf(space).flatMap((ring) => pairs(ring, true).flatMap(([p, q]): number[] => {
      const [vx, vy] = [q[0] - p[0], q[1] - p[1]];
      const cross = ux * vy - uy * vx;
      if (Math.abs(cross) < 1e-9) return [];
      const [t, s] = [((p[0] - end[0]) * vy - (p[1] - end[1]) * vx) / cross, ((p[0] - end[0]) * uy - (p[1] - end[1]) * ux) / cross];
      return t > 0 && s >= 0 && s <= 1 ? [t] : [];
    }));
    return hits.length > 0 ? onward(Math.min(...hits) + beyond) : end;
  };
  const [first, last] = [line[0], line[line.length - 1]];
  if (!first || !last) return [...line];
  return [extended(first, line[1]), ...line.slice(1, -1), extended(last, line[line.length - 2])];
};

export const overlapping = (a: readonly [number, number, number, number], b: readonly [number, number, number, number]): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Joins the spaces on both sides of a wall that is taken away. */
export const openWall = (draft: Draft, wall: Wall): void => {
  const [a, b] = wall.axisM;
  const [axis, length] = [segment(a, b), lengthOf(segment(a, b))];
  const thickness = wall.thicknessM.value;
  const spaces = shown(draft.plan).filter((s) => overlapping(boxOf(s.outlineM), grow(boxOf([a, b]), thickness)));
  const onAxis = (t: number): Point => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
  // The neighbours can only change where an outline has a corner.
  const stops = [0, length, ...spaces.flatMap((s) => regionOf(s).flat()).filter((p) => distanceTo(axis, p) < thickness / 2 + 0.01).map((p) => distance(a, nearestOn(axis, p)))].sort((p, q) => p - q);
  const strips: { readonly sides: readonly [Space, Space]; readonly body: Point[] }[] = [];
  stops.slice(1).forEach((to, i) => {
    const from = stops[i] ?? to;
    if (to - from < 0.01) return;
    const part: readonly [Point, Point] = [onAxis(from), onAxis(to)];
    const [left, right] = [0, 1].map((side) => besides(part, side, thickness / 2).slice(0, 6).map((p) => spaceAt(spaces, p)).find((s) => s !== null));
    if (left && right) strips.push({ sides: [left, right], body: bodyOf(part, thickness, 0.0002, 0.001) });
  });
  const groups = new Groups(spaces.length);
  for (const { sides: [p, q] } of strips) groups.join(spaces.indexOf(p), spaces.indexOf(q));
  for (const list of groups.lists()) {
    const members = list.flatMap((i) => spaces[i] ?? []);
    const bodies = strips.filter((s) => members.includes(s.sides[0])).map((s) => s.body);
    if (bodies.length === 0) continue;
    const [piece] = overlay([...members.map(regionOf), ...bodies.map((body) => [body])], every).pieces;
    if (piece) draft.unite(members, piece);
  }
};

/**
 * Puts walls on their middle lines and takes the floor under them from the spaces they stand in. There they reach
 * `beyond` their ends, so that no corner stays free where a slanted wall meets another.
 */
const placeWalls = (draft: Draft, lines: readonly (readonly [Point, Point])[], thicknessM: number, beyond: number): void => {
  const spaces = shown(draft.plan);
  const like = draft.plan.walls[0];
  const made = lines.map(([a, b]): Wall => {
    const height = spaceAt(spaces, middleOf([a, b]))?.ceilingHeightM.value ?? like?.heightM.value;
    return {
      id: draft.take('W', 4), status: 'edited', axisM: [at(a), at(b)], thicknessM: { basis: 'user', value: thicknessM },
      heightM: { basis: 'assumed', value: height ?? USUAL_CEILING_M, rule: height === undefined ? 'default ceiling height' : 'ceiling height of the space' },
      wallType: 'unspecified', finish: { basis: 'assumed', value: 'unspecified', rule: 'default wall finish' },
    };
  });
  draft.plan = { ...draft.plan, walls: [...draft.plan.walls, ...made] };
  for (const space of spaces) {
    const region = regionOf(space);
    // Not in those on the other side of the wall they end at, which may be thinner than they reach.
    const own = lines.filter((line) => sharedAreaM2(region, [bodyOf(line, thicknessM)]) >= 1e-4).map((line): Region => [bodyOf(line, thicknessM, beyond)]);
    if (own.length === 0) continue;
    const pieces = overlay([region, ...own], only).pieces.filter((p) => areaOf(ringsOf(p)) >= MIN_AREA_M2);
    if (pieces.length > 0) draft.divide(space, pieces, []);
  }
};

export const addWall = (draft: Draft, [a, b]: readonly [Point, Point], thicknessM: number): void => {
  const [from = a, to = b] = reach([a, b], shown(draft.plan), 0);
  if (distance(from, to) < 0.05) throw new EditError('too-small');
  placeWalls(draft, [[from, to]], thicknessM, thicknessM);
};

/** Parts of a line, as distances from its start, along which no wall stands yet. */
const withoutWall = (draft: Draft, [a, b]: readonly [Point, Point]): (readonly [number, number])[] => {
  const length = distance(a, b);
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const taken = draft.plan.walls.filter((w) => w.status !== 'rejected').flatMap(({ axisM: [p, q], thicknessM: { value: thickness } }): [number, number][] => {
    const across = [p, q].map((e) => Math.abs((e[0] - a[0]) * -uy + (e[1] - a[1]) * ux));
    if (Math.max(...across) > thickness / 2 + 0.01) return [];
    const [s, t] = [p, q].map((e) => (e[0] - a[0]) * ux + (e[1] - a[1]) * uy) as [number, number];
    return [[Math.min(s, t), Math.max(s, t)]];
  }).sort((p, q) => p[0] - q[0]);
  const free: (readonly [number, number])[] = [];
  let from = 0;
  for (const [start, end] of [...taken, [length, length] as const]) {
    if (Math.min(start, length) > from + 1e-6) free.push([from, Math.min(start, length)]);
    from = Math.max(from, end);
  }
  return free;
};

/** Walls along an outline where none stand yet, then a space on every free floor inside it. */
export const addRoom = (draft: Draft, outline: readonly Point[], thicknessM: number): void => {
  const ring = outline.map(at).filter((p, i, all) => distance(p, all[(i + 1) % all.length] ?? p) > 0.01);
  if (ring.length < 3 || outlineIssues(ring).length > 0 || polygonAreaM2(ring) < MIN_AREA_M2 || widthOf([ring]) < MIN_WIDTH_M + thicknessM) throw new EditError('too-small');
  const before = draft.plan;
  // At a corner a wall goes on to the far face of the one it meets, so that no notch is left on the outside. A thinner
  // wall that stands there already has a room behind it.
  const reachAt = (corner: Point, [a, b]: readonly [Point, Point]): number => {
    const [dx, dy, length] = [b[0] - a[0], b[1] - a[1], distance(a, b)];
    const met = before.walls.filter(({ status, axisM: [p, q], thicknessM: { value } }) => status !== 'rejected' && distanceTo(segment(p, q), corner) <= value / 2 + 0.01
      && Math.abs(dx * (q[1] - p[1]) - dy * (q[0] - p[0])) > 0.1 * length * distance(p, q));
    return met.length > 0 ? Math.max(...met.map((w) => w.thicknessM.value / 2)) : thicknessM / 2;
  };
  const lines = pairs(ring, true).flatMap(([a, b]) => {
    const length = distance(a, b);
    const on = (t: number): Point => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
    return withoutWall(draft, [a, b]).filter(([s, t]) => t - s > Math.max(0.05, thicknessM / 2 + 0.01))
      .map(([s, t]): readonly [Point, Point] => [on(s < 1e-6 ? -reachAt(a, [a, b]) : s), on(t > length - 1e-6 ? length + reachAt(b, [a, b]) : t)]);
  });
  if (lines.length > 0) placeWalls(draft, lines, thicknessM, 0);
  const pieces = freeFloor(draft.plan, ring);
  for (const piece of pieces) draft.connect(draft.addSpace(piece));
  if (draft.plan === before) throw new EditError('nothing');
};

/** Floor inside an outline that neither walls, columns nor spaces cover, the largest piece first. */
export const freeFloor = (plan: FloorPlan, outline: readonly Point[]): Piece[] => {
  const box = boxOf(outline);
  const taken: Region[] = [
    ...shown(plan).filter((s) => overlapping(boxOf(s.outlineM), box)).map(regionOf),
    ...plan.walls.filter((w) => w.status !== 'rejected' && overlapping(grow(boxOf(w.axisM), w.thicknessM.value), box)).map((w) => [bodyOf(w.axisM, w.thicknessM.value)]),
    ...plan.columns.filter((c) => c.status !== 'rejected' && overlapping(boxOf(c.outlineM), box)).map((c) => [c.outlineM]),
  ];
  return overlay([[outline], ...taken], only).pieces.filter((p) => areaOf(ringsOf(p)) >= MIN_AREA_M2 && widthOf(ringsOf(p)) >= MIN_WIDTH_M);
};

export const describeOpening = (draft: Draft, { target, heightM, sillHeightM, swing }: Extract<EditCommand, { type: 'describe-opening' }>): void => {
  const old = draft.plan.openings.find((o) => o.id === target);
  if (!old) throw new EditError('missing');
  if (heightM === undefined && sillHeightM === undefined && swing === undefined) throw new EditError('nothing');
  const opening: FloorPlan['openings'][number] = {
    ...(swing === undefined ? old : without(old, 'swing')), status: 'edited', ...(swing ? { swing } : {}),
    ...(heightM === undefined ? {} : { heightM: { basis: 'user', value: heightM } }), ...(sillHeightM === undefined ? {} : { sillHeightM: { basis: 'user', value: sillHeightM } }),
  };
  draft.plan = { ...draft.plan, openings: draft.plan.openings.map((o) => (o === old ? opening : o)) };
};

export const addOpening = (draft: Draft, { kind, atM, widthM }: Extract<EditCommand, { type: 'add-opening' }>): void => {
  const { plan } = draft;
  const wall = plan.walls.filter((w) => w.status !== 'rejected').map((w) => ({ w, gap: distanceTo(segment(...w.axisM), atM) - w.thicknessM.value / 2 })).sort((p, q) => p.gap - q.gap)[0];
  if (!wall || wall.gap > WALL_REACH_M) throw new EditError('no-wall');
  const [a, b] = wall.w.axisM;
  const axis = segment(a, b);
  const length = lengthOf(axis);
  if (widthM > length + 0.001) throw new EditError('no-room');
  const centre = Math.min(Math.max(distance(a, nearestOn(axis, atM)), widthM / 2), length - widthM / 2);
  const [low, high] = [Math.max(0, centre - widthM / 2), Math.min(length, centre + widthM / 2)];
  const onAxis = (t: number): Point => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
  const taken = plan.openings.some((o) => {
    if (o.wallId !== wall.w.id) return false;
    const [p, q] = o.spanM.map((e) => distance(a, nearestOn(axis, e))) as [number, number];
    return Math.min(p, q) < high - 0.01 && Math.max(p, q) > low + 0.01;
  });
  if (taken) throw new EditError('no-room');
  const span: [[number, number], [number, number]] = [at(onAxis(low)), at(onAxis(high))];
  const spaces = shown(plan);
  const joins = [0, 1].map((side) => besides(span, side, wall.w.thicknessM.value / 2).map((p) => spaceAt(spaces, p)?.id).find((id) => id !== undefined) ?? OUTDOOR) as [string, string];
  if (joins[0] === joins[1]) throw new EditError('one-space');
  const like = plan.openings.find((o) => o.kind === kind && o.heightM.basis === 'assumed');
  const window = kind === 'window';
  draft.plan = {
    ...plan,
    openings: [...plan.openings, {
      id: draft.take('D', 4), status: 'edited', kind, wallId: wall.w.id, joins, spanM: span,
      heightM: { basis: 'assumed', value: like?.heightM.value ?? (window ? 1.2 : 2.1), rule: like ? `same as ${like.id}` : 'default opening height' },
      sillHeightM: { basis: 'assumed', value: window ? like?.sillHeightM.value ?? 0.9 : 0, rule: window ? 'default window sill' : 'door without sill' },
    }],
  };
};
