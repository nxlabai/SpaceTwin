import { areaWithHolesM2, contains, polygonAreaM2, sharedAreaM2 } from '../../core/geometry.ts';
import type { Point, Region } from '../../core/geometry.ts';
import { usualHeight } from '../../core/item-model.ts';
import { OUTDOOR, outlineSlackM2 } from '../../core/outline.ts';
import type { Edit, EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { Groups, boxOf, distance, distanceTo, grow, lengthOf, nearestOn, segment } from '../recognize/segments.ts';
import type { RoomTag } from '../recognize/tags.ts';
import { Draft, EditError, at, besides, idsOf, middleOf, outlineOf, placesOf, regionOf, renameIds, shown, spaceAt, spotIn, without } from './draft.ts';
import { overlay, ringsOf, widthOf } from './polygon.ts';

/** Narrower than this is a strip beside a wall, not a room. */
const MIN_WIDTH_M = 0.3;
const MIN_AREA_M2 = 0.05;
const WALL_REACH_M = 0.6;

type Wall = FloorPlan['walls'][number];
type Line = readonly (readonly [Point, Point])[];
const every = (inside: readonly boolean[]): boolean => inside.some(Boolean);
const only = ([first, ...others]: readonly boolean[]): boolean => first === true && !others.some(Boolean);
const pairs = (line: readonly Point[], closed = false): Line => (closed && line[0] ? [...line, line[0]] : line).slice(1).map((p, i) => [line[i] ?? p, p]);
const areaOf = (region: Region): number => areaWithHolesM2(region[0] ?? [], region.slice(1));
/** Rectangle of a wall, longer by `beyond` at both ends and thicker by `wider` on both sides. */
const bodyOf = ([a, b]: readonly [Point, Point], thickness: number, beyond = 0, wider = 0): Point[] => {
  const length = lengthOf(segment(a, b)) || 1;
  const [ux, uy, half] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, thickness / 2 + wider];
  const corner = (p: Point, along: number, across: number): Point => [p[0] + ux * along - uy * across, p[1] + uy * along + ux * across];
  return [corner(a, -beyond, -half), corner(b, beyond, -half), corner(b, beyond, half), corner(a, -beyond, half)];
};

/** Takes the ends of a line that lie inside a space on to its outline, and `beyond` past it. */
const reach = (line: readonly Point[], spaces: readonly Space[], beyond: number): Point[] => {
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

/** Everything a list of ids refers to, or an error when one is missing. */
const spacesOf = (draft: Draft, ids: readonly string[]): Space[] => [...new Set(ids)].map((id) => draft.space(id));

const groupUp = (draft: Draft, members: readonly Space[]): void => {
  const ids = new Set(members.map((s) => s.id));
  const head = members.find((s) => s.number !== undefined) ?? [...members].sort((a, b) => areaOf(regionOf(b)) - areaOf(regionOf(a)))[0];
  if (!head || ids.size < 2) throw new EditError('nothing');
  const joins = (s: Space) => ids.has(s.id) || (s.zoneId !== undefined && ids.has(s.zoneId));
  if (members.every((s) => (s.zoneId ?? s.id) === (head.zoneId ?? head.id))) throw new EditError('nothing');
  draft.plan = {
    ...draft.plan,
    spaces: draft.plan.spaces.map((s): Space => {
      if (!joins(s)) return s;
      return s.id === head.id ? without(s, 'zoneId') : { ...s, zoneId: head.id };
    }),
  };
};

/** Joins the spaces on both sides of a wall that is taken away. */
const openWall = (draft: Draft, wall: Wall): void => {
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
const overlapping = (a: readonly [number, number, number, number], b: readonly [number, number, number, number]): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Takes spaces out of the groups they share with other spaces. */
const detach = (draft: Draft, members: readonly Space[]): void => {
  const inside = new Set(members.map((s) => s.id));
  for (const zone of new Set(members.map((s) => s.zoneId ?? s.id))) {
    const others = shown(draft.plan).filter((s) => !inside.has(s.id) && (s.zoneId ?? s.id) === zone);
    if (others.length === 0) continue;
    const own = members.filter((s) => (s.zoneId ?? s.id) === zone).map((s) => s.id);
    const free = [...own, ...(own.includes(zone) ? others.map((s) => s.id) : [])];
    draft.plan = { ...draft.plan, spaces: draft.plan.spaces.map((s): Space => (free.includes(s.id) && s.zoneId !== undefined ? without(s, 'zoneId') : s)) };
    for (const part of [own, own.includes(zone) ? others.map((s) => s.id) : []]) if (part.length > 1) groupUp(draft, part.map((id) => draft.space(id)));
  }
};

/** Divides open spaces along an outline, then treats everything inside it as one area. */
const fit = (draft: Draft, outline: readonly Point[]): void => {
  const box = boxOf(outline);
  const edges = pairs(outline, true);
  for (const space of shown(draft.plan)) {
    if (!overlapping(boxOf(space.outlineM), box)) continue;
    const region = regionOf(space);
    const { pieces, seams } = overlay([region], every, edges);
    if (pieces.length < 2) continue;
    const thin = pieces.map((p) => widthOf(ringsOf(p)) < MIN_WIDTH_M);
    const inside = pieces.map((p) => contains([outline], spotIn({ outlineM: p.outline.map(at), holesM: p.holes.map((h) => h.map(at)) })));
    // Designers draw such outlines on a face or the middle of a wall. The strip that is left over stays with its room.
    const side = pieces.map((_, i) => {
      if (thin[i] !== true) return inside[i];
      const beside = seams.filter((s) => s.left === i || s.right === i).map((s) => ({ other: s.left === i ? s.right : s.left, length: s.line.slice(1).reduce((sum, p, k) => sum + distance(p, s.line[k] ?? p), 0) }));
      const [widest] = beside.filter((n) => thin[n.other] !== true).sort((p, q) => q.length - p.length);
      return widest ? inside[widest.other] : inside[i];
    });
    if (new Set(side).size < 2) continue;
    const cuts = seams.filter((s) => side[s.left] !== side[s.right]).flatMap((s) => pairs(s.line));
    const divided = overlay([region], every, cuts);
    if (divided.pieces.length > 1) draft.divide(space, divided.pieces, divided.seams);
  }
  const inside = () => shown(draft.plan).filter((s) => overlapping(boxOf(s.outlineM), box) && sharedAreaM2(regionOf(s), [outline]) > 0.5 * areaOf(regionOf(s)));
  detach(draft, inside());
  const within = inside();
  if (within.length > 1 && !within.every((s) => (s.zoneId ?? s.id) === (within[0]?.zoneId ?? within[0]?.id))) groupUp(draft, within);
};

const addWall = (draft: Draft, [a, b]: readonly [Point, Point], thicknessM: number): void => {
  const spaces = shown(draft.plan);
  const [from = a, to = b] = reach([a, b], spaces, 0);
  if (distance(from, to) < 0.05) throw new EditError('too-small');
  const cutter: Region = [bodyOf([from, to], thicknessM, thicknessM)];
  const like = draft.plan.walls[0];
  const wall: Wall = {
    id: draft.take('W', 4), status: 'edited', axisM: [at(from), at(to)], thicknessM: { basis: 'user', value: thicknessM },
    heightM: { basis: 'assumed', value: spaceAt(spaces, middleOf([from, to]))?.ceilingHeightM.value ?? like?.heightM.value ?? 2.7, rule: 'ceiling height of the space' },
    wallType: 'unspecified', finish: { basis: 'assumed', value: like?.finish.value ?? 'unspecified', rule: like ? `same as ${like.id}` : 'default wall finish' },
  };
  draft.plan = { ...draft.plan, walls: [...draft.plan.walls, wall] };
  for (const space of spaces) {
    const region = regionOf(space);
    if (sharedAreaM2(region, cutter) < 1e-4) continue;
    const pieces = overlay([region, cutter], only).pieces.filter((p) => areaOf(ringsOf(p)) >= MIN_AREA_M2);
    if (pieces.length > 0) draft.divide(space, pieces, []);
  }
};

const addOpening = (draft: Draft, { kind, atM, widthM }: Extract<EditCommand, { type: 'add-opening' }>): void => {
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

const change = (draft: Draft, command: EditCommand): void => {
  const { plan } = draft;
  switch (command.type) {
    case 'status': {
      const ids = new Set(command.targets);
      const known = idsOf(plan);
      if ([...ids].some((id) => !known.has(id))) throw new EditError('missing');
      const mark = <T extends { id: string; status: Space['status'] }>(list: T[]): T[] => list.map((e) => (ids.has(e.id) ? { ...e, status: command.status } : e));
      if (command.status !== 'rejected') {
        // What was excluded may have been given to another space in the meantime.
        const others = shown(plan).filter((s) => !ids.has(s.id));
        for (const s of plan.spaces.filter((e) => ids.has(e.id) && e.status === 'rejected')) {
          if (others.some((o) => overlapping(boxOf(o.outlineM), boxOf(s.outlineM)) && sharedAreaM2(regionOf(o), regionOf(s)) > outlineSlackM2(s.outlineM))) throw new EditError('overlap');
        }
      }
      draft.plan = {
        ...plan, spaces: mark(plan.spaces), walls: mark(plan.walls), columns: mark(plan.columns), openings: mark(plan.openings),
        virtualBoundaries: mark(plan.virtualBoundaries), items: mark(plan.items), sensors: mark(plan.sensors),
      };
      return;
    }
    case 'describe': {
      const old = draft.space(command.target);
      if (typeof command.number === 'string' && plan.spaces.some((s) => s !== old && s.number === command.number)) throw new EditError('number-taken');
      const { number, ...rest } = old;
      const kept = command.number === undefined ? number : command.number ?? undefined;
      const space: Space = {
        ...rest, status: 'edited', ...(kept !== undefined ? { number: kept } : {}),
        ...(command.name ? { name: command.name } : {}), ...(command.spaceType !== undefined ? { spaceType: command.spaceType } : {}),
        ...(command.ceilingHeightM !== undefined ? { ceilingHeightM: { basis: 'user', value: command.ceilingHeightM } } : {}),
      };
      draft.plan = { ...plan, spaces: plan.spaces.map((s) => (s === old ? space : s)) };
      return;
    }
    case 'split': {
      const space = draft.space(command.target);
      const { pieces, seams } = overlay([regionOf(space)], every, pairs(reach(command.lineM, [space], 0.01)));
      if (pieces.length < 2) throw new EditError('no-division');
      draft.divide(space, pieces, seams);
      return;
    }
    case 'merge': {
      const members = spacesOf(draft, command.targets);
      const { pieces } = overlay(members.map(regionOf), every);
      const [piece, other] = pieces;
      if (!piece || other || members.length < 2) throw new EditError('apart');
      draft.unite(members, piece);
      return;
    }
    case 'group':
      groupUp(draft, spacesOf(draft, command.targets));
      return;
    case 'ungroup': {
      const ids = new Set(spacesOf(draft, command.targets).map((s) => s.id));
      if (!plan.spaces.some((s) => s.zoneId !== undefined && (ids.has(s.id) || ids.has(s.zoneId)))) throw new EditError('nothing');
      draft.plan = {
        ...plan,
        spaces: plan.spaces.map((s): Space => (s.zoneId !== undefined && (ids.has(s.id) || ids.has(s.zoneId)) ? without(s, 'zoneId') : s)),
      };
      return;
    }
    case 'fit':
      if (polygonAreaM2(command.outlineM) < MIN_AREA_M2) throw new EditError('too-small');
      fit(draft, command.outlineM);
      if (draft.plan === plan) throw new EditError('nothing');
      return;
    case 'add-space': {
      const box = boxOf(command.outlineM);
      const taken: Region[] = [
        ...shown(plan).filter((s) => overlapping(boxOf(s.outlineM), box)).map(regionOf),
        ...plan.walls.filter((w) => w.status !== 'rejected' && overlapping(grow(boxOf(w.axisM), w.thicknessM.value), box)).map((w) => [bodyOf(w.axisM, w.thicknessM.value)]),
        ...plan.columns.filter((c) => c.status !== 'rejected' && overlapping(boxOf(c.outlineM), box)).map((c) => [c.outlineM]),
      ];
      const [piece] = overlay([[command.outlineM], ...taken], only).pieces;
      if (!piece || areaOf(ringsOf(piece)) < MIN_AREA_M2 || widthOf(ringsOf(piece)) < MIN_WIDTH_M) throw new EditError('too-small');
      draft.connect(draft.addSpace(piece));
      return;
    }
    case 'add-wall':
      addWall(draft, command.lineM, command.thicknessM);
      return;
    case 'remove-wall': {
      const wall = plan.walls.find((w) => w.id === command.target);
      if (!wall) throw new EditError('missing');
      draft.plan = { ...plan, walls: plan.walls.filter((w) => w !== wall), openings: plan.openings.filter((o) => o.wallId !== wall.id) };
      openWall(draft, wall);
      return;
    }
    case 'add-opening':
      addOpening(draft, command);
      return;
    case 'remove-opening':
      if (!plan.openings.some((o) => o.id === command.target)) throw new EditError('missing');
      draft.plan = { ...plan, openings: plan.openings.filter((o) => o.id !== command.target) };
      return;
    case 'classify': {
      const { definitionId, category } = command;
      if (!plan.items.some((i) => i.definitionId === definitionId && i.category !== category)) throw new EditError(plan.items.some((i) => i.definitionId === definitionId) ? 'nothing' : 'missing');
      const usual = category === null ? null : usualHeight(category, plan.shapes?.find((s) => s.definitionId === definitionId));
      draft.plan = {
        ...plan,
        items: plan.items.flatMap((i) => (i.definitionId !== definitionId ? [i] : category === null ? [] : [{ ...i, category, status: 'edited' as const, ...(usual && i.heightM.basis === 'assumed' ? { heightM: usual } : {}) }])),
      };
      return;
    }
    case 'dismiss':
      return;
  }
};

export interface ApplyOptions {
  /** Room tags of the drawing. They name the parts of a divided space. */
  readonly tags?: readonly RoomTag[];
  readonly at: string;
  /** Record of the change when it was first made, to give everything the same ids. */
  readonly record?: Pick<Edit, 'id' | 'created'>;
  /** Ids that must not be used, also for the change itself, such as those of elements that a revised drawing no longer has. */
  readonly reserved?: Iterable<string>;
}

/** Makes one change. Returns the new plan with the change in its record, or throws an `EditError` and changes nothing. */
export const applyEdit = (plan: FloorPlan, command: EditCommand, options: ApplyOptions): FloorPlan => {
  const draft = new Draft(plan, options.tags ?? [], options.record?.created ?? [], options.reserved ?? []);
  change(draft, command);
  const before = idsOf(plan);
  // New lines and openings take the ids they had when the change was first made, the nearest first. Spaces have them already.
  const fresh = placesOf(draft.plan);
  for (const id of before) fresh.delete(id);
  const names = new Map<string, string>();
  const matches = (options.record?.created ?? []).filter((c) => !fresh.has(c.id) && !before.has(c.id)).flatMap((c) => [...fresh].filter(([id]) => id[0] === c.id[0] && !id.includes('-'))
    .map(([id, p]) => ({ id, to: c.id, gap: distance(p, c.atM) }))).sort((p, q) => p.gap - q.gap);
  for (const { id, to } of matches) if (!names.has(id) && ![...names.values()].includes(to)) names.set(id, to);
  draft.plan = renameIds(draft.plan, names);
  const after = idsOf(draft.plan);
  const numbers = [...plan.edits.map((e) => e.id), ...options.reserved ?? []].map((id) => Number(/^E(\d+)$/.exec(id)?.[1] ?? 0));
  const edit: Edit = {
    id: options.record?.id ?? `E${String(numbers.reduce((max, n) => Math.max(max, n), 0) + 1).padStart(4, '0')}`,
    at: options.at, command,
    created: [...fresh].map(([id, p]) => ({ id: names.get(id) ?? id, atM: at(p) })),
    deleted: [...before].filter((id) => !after.has(id)),
  };
  return { ...draft.plan, edits: [...plan.edits, edit] };
};
