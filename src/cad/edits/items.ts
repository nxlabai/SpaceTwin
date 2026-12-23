import { catalogueItem, catalogueShape, definitionOf } from '../../core/catalogue.ts';
import type { Point } from '../../core/geometry.ts';
import { USUAL_LIGHT } from '../../core/item-model.ts';
import type { EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import { EditError, at, shown, spaceAt, without } from './draft.ts';
import type { Draft } from './draft.ts';

type Item = FloorPlan['items'][number];
const mm = (v: number): number => Math.round(v * 1000) / 1000;
/** A lamp this near to the ceiling hangs from it. */
const AT_CEILING_M = 0.05;

/** Space that a place lies in. Items cannot stand in walls or outside. */
const roomAt = (draft: Draft, p: Point): Space => {
  const space = spaceAt(shown(draft.plan), p);
  if (!space) throw new EditError('outside');
  return space;
};
const itemOf = (draft: Draft, id: string): Item => {
  const item = draft.plan.items.find((i) => i.id === id);
  if (!item) throw new EditError('missing');
  return item;
};
const replace = (draft: Draft, items: readonly Item[]): void => {
  const by = new Map(items.map((i) => [i.id, i]));
  draft.plan = { ...draft.plan, items: draft.plan.items.map((i) => by.get(i.id) ?? i) };
};
/** Keeps a lamp under the ceiling when the ceiling is at another height than before. */
const hung = (item: Item, before: number, after: number): Item => {
  const [x, y, z] = item.positionM;
  if (item.category !== 'lighting' || before === after || Math.abs(z + item.heightM.value - before) > AT_CEILING_M) return item;
  return { ...item, positionM: [x, y, mm(Math.max(0, after - item.heightM.value))] };
};
export const followCeiling = (draft: Draft, old: Space, now: Space): void => {
  replace(draft, draft.plan.items.filter((i) => i.spaceId === now.id).map((i) => hung(i, old.ceilingHeightM.value, now.ceilingHeightM.value)));
};

export const addItems = (draft: Draft, { model, placesM, rotationDeg }: Extract<EditCommand, { type: 'add-item' }>): void => {
  const found = catalogueItem(model);
  if (!found) throw new EditError('missing');
  const rule = `usual size: ${found.id}`;
  const made = placesM.map((p): Item => {
    const space = roomAt(draft, p);
    const base = found.mount === 'ceiling' ? Math.max(0, space.ceilingHeightM.value - found.heightM) : found.mount ?? 0;
    return {
      id: draft.take('I', 5), status: 'edited', category: found.category, definitionId: definitionOf(found.id), model: found.id, spaceId: space.id,
      positionM: [...at(p), mm(base)], rotationDeg, mirrored: false, widthM: found.widthM, depthM: found.depthM, heightM: { basis: 'assumed', value: found.heightM, rule },
      ...(found.light ? { light: { fluxLm: { basis: 'assumed', value: found.light.fluxLm, rule }, colourK: { basis: 'assumed', value: found.light.colourK, rule } } } : {}),
    };
  });
  const shapes = draft.plan.shapes ?? [];
  const known = shapes.some((s) => s.definitionId === definitionOf(found.id));
  draft.plan = { ...draft.plan, items: [...draft.plan.items, ...made], shapes: known ? shapes : [...shapes, catalogueShape(found)] };
};

export const copyItem = (draft: Draft, target: string, place: Point): void => {
  const old = itemOf(draft, target);
  const [from, space] = [draft.plan.spaces.find((s) => s.id === old.spaceId), roomAt(draft, place)];
  // The copy is no object of the drawing, and a name belongs to one machine.
  const copy: Item = { ...without(old, 'sourceRef', 'name'), id: draft.take('I', 5), status: 'edited', spaceId: space.id, positionM: [...at(place), old.positionM[2]] };
  draft.plan = { ...draft.plan, items: [...draft.plan.items, from ? hung(copy, from.ceilingHeightM.value, space.ceilingHeightM.value) : copy] };
};

type Change = Extract<EditCommand, { type: 'edit-item' }>;
const changed = (draft: Draft, old: Item, atM: Point | null, { rotationDeg, name, widthM, depthM, heightM, baseM, fluxLm, colourK }: Change): Item => {
  const lamp = old.category === 'lighting';
  if ((fluxLm !== undefined || colourK !== undefined) && !lamp) throw new EditError('nothing');
  let item: Item = { ...(name === undefined ? old : without(old, 'name')), status: 'edited', ...(name ? { name } : {}) };
  if (atM) {
    const [from, space] = [draft.plan.spaces.find((s) => s.id === old.spaceId), roomAt(draft, atM)];
    item = { ...item, spaceId: space.id, positionM: [...at(atM), item.positionM[2]] };
    if (from) item = hung(item, from.ceilingHeightM.value, space.ceilingHeightM.value);
  }
  // Exactly 0 on a lamp of the drawing means that nobody knows how high it hangs.
  const lowestM = lamp && old.model === undefined ? 0.001 : 0;
  const usual = (value: number) => ({ basis: 'assumed' as const, value, rule: 'usual lamp' });
  const light = item.light ?? { fluxLm: usual(USUAL_LIGHT.fluxLm), colourK: usual(USUAL_LIGHT.colourK) };
  const ceilingM = draft.plan.spaces.find((s) => s.id === item.spaceId)?.ceilingHeightM.value;
  if (lamp && heightM !== undefined && ceilingM !== undefined && Math.abs(item.positionM[2] + item.heightM.value - ceilingM) <= AT_CEILING_M) {
    item = { ...item, positionM: [item.positionM[0], item.positionM[1], mm(Math.max(0, ceilingM - heightM))] };
  }
  return {
    ...item, rotationDeg: rotationDeg ?? item.rotationDeg, widthM: widthM ?? item.widthM, depthM: depthM ?? item.depthM,
    ...(heightM === undefined ? {} : { heightM: { basis: 'user', value: heightM } }),
    ...(baseM === undefined ? {} : { positionM: [item.positionM[0], item.positionM[1], mm(Math.max(baseM, lowestM))] }),
    ...(fluxLm === undefined && colourK === undefined ? {} : {
      light: { fluxLm: fluxLm === undefined ? light.fluxLm : { basis: 'user', value: fluxLm }, colourK: colourK === undefined ? light.colourK : { basis: 'user', value: colourK } },
    }),
  };
};

export const editItems = (draft: Draft, command: Change): void => {
  const { targets, atM } = command;
  if (Object.entries(command).every(([key, value]) => key === 'type' || key === 'targets' || value === undefined)) throw new EditError('nothing');
  const items = [...new Set(targets)].map((id) => itemOf(draft, id));
  const [first] = items;
  const [dx, dy] = atM && first ? [atM[0] - first.positionM[0], atM[1] - first.positionM[1]] : [0, 0];
  replace(draft, items.map((i) => changed(draft, i, !atM ? null : i === first ? atM : [i.positionM[0] + dx, i.positionM[1] + dy], command)));
};

export const blockHeight = (draft: Draft, definitionId: string, heightM: number): void => {
  const items = draft.plan.items.filter((i) => i.definitionId === definitionId);
  if (items.length === 0) throw new EditError('missing');
  if (items.every((i) => i.heightM.basis === 'user' && i.heightM.value === heightM)) throw new EditError('nothing');
  replace(draft, items.map((i): Item => ({ ...i, status: i.status === 'rejected' ? 'rejected' : 'edited', heightM: { basis: 'user', value: heightM } })));
};

export const removeItems = (draft: Draft, targets: readonly string[]): void => {
  const gone = new Set(targets);
  for (const id of gone) itemOf(draft, id);
  const items = draft.plan.items.filter((i) => !gone.has(i.id));
  const used = new Set(items.map((i) => i.definitionId));
  // Shapes from the catalogue come back with the next item. Those of the drawing stay.
  const shapes = draft.plan.shapes?.filter((s) => used.has(s.definitionId) || !s.definitionId.startsWith(definitionOf('')));
  draft.plan = { ...draft.plan, items, ...(shapes ? { shapes } : {}) };
};

export const finish = (draft: Draft, { targets, finish: value, part }: Extract<EditCommand, { type: 'finish' }>): void => {
  const { plan } = draft;
  const ids = new Set(targets);
  const known = new Set([...plan.spaces, ...(part ? [] : plan.walls)].map((e) => e.id));
  if ([...ids].some((id) => !known.has(id))) throw new EditError('missing');
  const next = value === null ? { basis: 'assumed' as const, value: 'unspecified', rule: 'by the use of the room' } : { basis: 'user' as const, value };
  const same = (now: Space['floorFinish'] | undefined) => (value === null ? now?.basis !== 'user' : now?.basis === 'user' && now.value === value);
  const now = [...plan.spaces.map((s) => [s.id, part ? s.wallFinish : s.floorFinish] as const), ...plan.walls.map((w) => [w.id, w.finish] as const)];
  if (now.every(([id, old]) => !ids.has(id) || same(old))) throw new EditError('nothing');
  // Whether the recognition was right is another question, so the status stays.
  const finished = (s: Space): Space => (!part ? { ...s, floorFinish: next } : value === null ? without(s, 'wallFinish') : { ...s, wallFinish: next });
  draft.plan = { ...plan, spaces: plan.spaces.map((s) => (ids.has(s.id) ? finished(s) : s)), walls: plan.walls.map((w) => (ids.has(w.id) ? { ...w, finish: next } : w)) };
};
