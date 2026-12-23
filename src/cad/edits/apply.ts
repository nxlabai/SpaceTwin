import { contains, polygonAreaM2, sharedAreaM2 } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import { usualHeight } from '../../core/item-model.ts';
import { outlineSlackM2 } from '../../core/outline.ts';
import type { Edit, EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { boxOf, distance } from '../recognize/segments.ts';
import type { RoomTag } from '../recognize/tags.ts';
import { Draft, EditError, at, idsOf, placesOf, regionOf, renameIds, shown, spotIn, without } from './draft.ts';
import { addItems, blockHeight, copyItem, editItems, finish, followCeiling, removeItems } from './items.ts';
import { overlay, ringsOf, widthOf } from './polygon.ts';
import { MIN_AREA_M2, MIN_WIDTH_M, addOpening, addRoom, addWall, areaOf, describeOpening, every, freeFloor, openWall, overlapping, pairs, reach } from './walls.ts';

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
      if (command.ceilingHeightM !== undefined) followCeiling(draft, old, space);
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
      const [piece] = freeFloor(plan, command.outlineM);
      if (!piece) throw new EditError('too-small');
      draft.connect(draft.addSpace(piece));
      return;
    }
    case 'add-room':
      addRoom(draft, command.outlineM, command.thicknessM);
      return;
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
        items: plan.items.flatMap((i) => (i.definitionId !== definitionId ? [i] : category === null ? [] : [{ ...(category === 'lighting' ? i : without(i, 'light')), category, status: 'edited' as const, ...(usual && i.heightM.basis === 'assumed' ? { heightM: usual } : {}) }])),
      };
      return;
    }
    case 'describe-opening':
      describeOpening(draft, command);
      return;
    case 'finish':
      finish(draft, command);
      return;
    case 'add-item':
      addItems(draft, command);
      return;
    case 'copy-item':
      copyItem(draft, command.target, command.atM);
      return;
    case 'edit-item':
      editItems(draft, command);
      return;
    case 'block-height':
      blockHeight(draft, command.definitionId, command.heightM);
      return;
    case 'remove-item':
      removeItems(draft, command.targets);
      return;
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
