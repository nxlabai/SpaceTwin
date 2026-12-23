import { contains, labelSpot } from '../../core/geometry.ts';
import type { Point, Region } from '../../core/geometry.ts';
import { OUTDOOR } from '../../core/outline.ts';
import type { Edit, FloorPlan, Space } from '../../core/schema/index.ts';
import type { RoomTag } from '../recognize/tags.ts';
import { distance, distanceTo, lengthOf, nearestOn, segment } from '../recognize/segments.ts';
import { ringsOf } from './polygon.ts';
import type { Piece, Seam } from './polygon.ts';

/** Why a change could not be made. The page has a sentence for each. */
export type EditProblem =
  /** An element the change speaks of is not in the plan. */
  | 'missing'
  | 'no-division' | 'apart' | 'number-taken' | 'no-wall' | 'no-room' | 'one-space' | 'overlap' | 'too-small'
  /** Everything is like that already. */
  | 'nothing' | 'outside';

export class EditError extends Error {
  readonly problem: EditProblem;
  constructor(problem: EditProblem) {
    super(problem);
    this.name = 'EditError';
    this.problem = problem;
  }
}

/** A tag that points at a wall line still speaks of the room beside it. */
const TAG_REACH_M = 0.4;
/** Where to look for the spaces on both sides of a line, measured from it. */
const BESIDE_M = [0.02, 0.05, 0.12, 0.3, 0.5];
const ON_LINE_M = 0.002;

type Opening = FloorPlan['openings'][number];
type Boundary = FloorPlan['virtualBoundaries'][number];
type Joins = Opening['joins'];

const round = (v: number): number => Math.round(v * 1e6) / 1e6;
export const at = ([x, y]: Point): [number, number] => [round(x), round(y)];
export const regionOf = (space: Pick<Space, 'outlineM' | 'holesM'>): Region => [space.outlineM, ...space.holesM ?? []];
export const outlineOf = (region: Region, p: Point): number => Math.min(...region.flatMap((ring) => ring.map((a, i) => distanceTo(segment(a, ring[(i + 1) % ring.length] ?? a), p))));
/** Spaces that count: the ones the user excluded are no floor. */
export const shown = (plan: FloorPlan): Space[] => plan.spaces.filter((s) => s.status !== 'rejected');

/** Space that contains a place or, within `reach`, lies next to it. */
export const spaceAt = (spaces: readonly Space[], p: Point, reach = 0): Space | null => {
  const inside = spaces.find((s) => contains(regionOf(s), p));
  if (inside || reach === 0) return inside ?? null;
  const near = spaces.map((s) => ({ s, gap: outlineOf(regionOf(s), p) })).sort((a, b) => a.gap - b.gap)[0];
  return near && near.gap <= reach ? near.s : null;
};

/** Tags of each space, by id. Tags that belong to none are under null. */
export const tagsBySpace = (spaces: readonly Space[], tags: readonly RoomTag[]): Map<string | null, RoomTag[]> => {
  const map = new Map<string | null, RoomTag[]>();
  for (const tag of tags) {
    const id = spaceAt(spaces, tag.at, TAG_REACH_M)?.id ?? null;
    map.set(id, [...map.get(id) ?? [], tag]);
  }
  return map;
};

/** The one tag that describes a space: the only one, or the only one with a room number. */
const leading = (tags: readonly RoomTag[]): RoomTag | undefined => {
  const numbered = tags.filter((t) => t.number !== undefined);
  return tags.length === 1 ? tags[0] : numbered.length === 1 ? numbered[0] : undefined;
};
const joinedName = (tags: readonly RoomTag[]): string => tags.flatMap((t) => t.name ?? t.number ?? []).join(' · ');

/** A plan being changed. Lists are replaced, never written into: older versions of the plan share them. */
export class Draft {
  plan: FloorPlan;
  readonly tags: readonly RoomTag[];
  /** Spaces this change made when it was first made. */
  readonly #planned: Edit['created'];
  readonly #used: Set<string>;

  constructor(plan: FloorPlan, tags: readonly RoomTag[], planned: Edit['created'], reserved: Iterable<string>) {
    const present = idsOf(plan);
    [this.plan, this.tags, this.#planned] = [plan, tags, planned.filter((c) => !present.has(c.id))];
    this.#used = new Set([...present, ...plan.edits.flatMap((e) => [...e.created.map((c) => c.id), ...e.deleted]), ...planned.map((c) => c.id), ...reserved]);
  }

  space(id: string): Space {
    const found = this.plan.spaces.find((s) => s.id === id);
    if (!found) throw new EditError('missing');
    return found;
  }

  /** Next free id. */
  take(prefix: string, digits: number): string {
    const last = [...this.#used].reduce((max, id) => (id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)) ? Math.max(max, Number(id.slice(prefix.length))) : max), 0);
    const id = `${prefix}${String(last + 1).padStart(digits, '0')}`;
    this.#used.add(id);
    return id;
  }

  #plannedSpace(piece: Piece): string | null {
    const k = this.#planned.findIndex((c) => c.id.startsWith(`${this.plan.level.id}-`) && contains(ringsOf(piece), c.atM));
    return k < 0 ? null : this.#planned.splice(k, 1)[0]?.id ?? null;
  }

  #newSpaceId(piece: Piece, number: string | undefined): string {
    const planned = this.#plannedSpace(piece);
    if (planned !== null) return planned;
    const wanted = number === undefined ? null : `${this.plan.level.id}-${number.replace(/[^A-Za-z0-9_-]/g, '-')}`;
    if (wanted === null || wanted.length > 64 || this.#used.has(wanted)) return this.take(`${this.plan.level.id}-S`, 3);
    this.#used.add(wanted);
    return wanted;
  }

  /** What the tags in a space say about it. A room number that another space has is left out. */
  #described(tags: readonly RoomTag[], id: string): Pick<Space, 'name'> & Partial<Pick<Space, 'number' | 'ceilingHeightM' | 'statedAreaM2' | 'sourceRef'>> {
    const single = leading(tags);
    const source = single ?? tags[0];
    const name = single?.name ?? joinedName(tags);
    return {
      ...(source ? { sourceRef: [...source.sourceRef] } : {}),
      ...(single?.number !== undefined && !this.plan.spaces.some((s) => s.number === single.number) ? { number: single.number } : {}),
      name: { ko: name || `공간 ${id.slice(this.plan.level.id.length + 1)}`, ...(single?.nameEn ? { en: single.nameEn } : {}) },
      ...(single?.statedAreaM2 !== undefined ? { statedAreaM2: single.statedAreaM2 } : {}),
      ...(single?.ceilingHeightM ? { ceilingHeightM: { basis: 'cad', value: single.ceilingHeightM.value, sourceRef: [...single.ceilingHeightM.sourceRef] } } : {}),
    };
  }

  /** A space made of free floor that no space had. */
  addSpace(piece: Piece): Space {
    const own = this.#tagsIn([piece], this.tags.filter((t) => !spaceAt(shown(this.plan), t.at)))[0] ?? [];
    const id = this.#newSpaceId(piece, leading(own)?.number);
    const like = this.plan.spaces[0];
    const space: Space = {
      id, status: 'edited', spaceType: 'unspecified', ...shapeOf(piece),
      ceilingHeightM: { basis: 'assumed', value: like?.ceilingHeightM.value ?? 2.7, rule: like ? `same as ${like.id}` : 'default ceiling height' },
      floorFinish: { basis: 'assumed', value: like?.floorFinish.value ?? 'unspecified', rule: like ? `same as ${like.id}` : 'default floor finish' },
      ...this.#described(own, id),
    };
    this.plan = { ...this.plan, spaces: [...this.plan.spaces, space] };
    return space;
  }

  /** Tags for each piece. Those on a wall line go to the nearest piece. */
  #tagsIn(pieces: readonly Piece[], tags: readonly RoomTag[]): RoomTag[][] {
    const lists = pieces.map((): RoomTag[] => []);
    for (const tag of tags) {
      const gaps = pieces.map((p, i) => ({ i, gap: contains(ringsOf(p), tag.at) ? 0 : outlineOf(ringsOf(p), tag.at) })).sort((a, b) => a.gap - b.gap);
      if (gaps[0] && gaps[0].gap <= TAG_REACH_M) lists[gaps[0].i]?.push(tag);
    }
    return lists;
  }

  /** Puts the parts of a space in its place. The part with its room number, or else the largest, stays the same space. */
  divide(old: Space, pieces: readonly Piece[], seams: readonly Seam[]): Space[] {
    const before = tagsBySpace(shown(this.plan), this.tags).get(old.id) ?? [];
    const own = this.#tagsIn(pieces, before);
    const planned = pieces.map((p) => this.#plannedSpace(p));
    const free = pieces.flatMap((_, i) => (planned[i] === null ? [i] : []));
    const keeper = free.find((i) => old.number !== undefined && own[i]?.some((t) => t.number === old.number)) ?? free[0] ?? 0;
    // Before the division the names of all its rooms stood in one space. That is no name for one of them.
    const collected = old.number === undefined && before.length > 1 && old.name.ko === joinedName(before);
    const place = this.plan.spaces.indexOf(old);
    const parts = pieces.map((piece, i): Space => {
      const tags = own[i] ?? [];
      if (i === keeper && !collected) return { ...without(old, 'holesM'), status: 'edited', ...shapeOf(piece) };
      const id = i === keeper ? old.id : planned[i] ?? this.#newSpaceId(piece, leading(tags)?.number);
      const height = old.ceilingHeightM;
      const space: Space = {
        ...without(old, 'holesM', 'number', 'statedAreaM2', 'sourceRef'), id,
        // A part without a tag has no name yet. It stays on the list of things to check.
        status: tags.length > 0 ? 'edited' : 'auto', ...shapeOf(piece),
        ceilingHeightM: height.basis === 'cad' ? { basis: 'assumed', value: height.value, rule: `same as ${old.id}` } : height,
        ...this.#described(tags, id),
      };
      this.plan = { ...this.plan, spaces: [...this.plan.spaces, space] };
      return space;
    });
    const boundaries = seams.flatMap((seam): Boundary[] => {
      const [left, right] = [parts[seam.left], parts[seam.right]];
      return left && right ? [{ id: this.take('V', 4), status: 'edited', lineM: seam.line.map(at), joins: [left.id, right.id] }] : [];
    });
    const others = this.plan.spaces.filter((s) => !parts.some((p) => p.id === s.id));
    this.plan = { ...this.plan, spaces: [...others.slice(0, place), ...parts, ...others.slice(place)] };
    this.settle(new Set([old.id]), parts);
    this.plan = { ...this.plan, virtualBoundaries: [...this.plan.virtualBoundaries, ...boundaries] };
    return parts;
  }

  /** One space in the place of several. */
  unite(targets: readonly Space[], piece: Piece): Space {
    const tags = tagsBySpace(shown(this.plan), this.tags);
    const kept = targets.find((s) => s.number !== undefined) ?? targets.find((s) => (tags.get(s.id) ?? []).length > 0) ?? targets[0];
    if (!kept) throw new EditError('missing');
    const gone = new Set(targets.map((s) => s.id));
    const space: Space = { ...without(kept, 'holesM', 'zoneId'), status: 'edited', ...shapeOf(piece) };
    // The group of the space that stays goes on, unless its head is among the joined.
    if (kept.zoneId !== undefined && !gone.has(kept.zoneId)) space.zoneId = kept.zoneId;
    this.plan = {
      ...this.plan,
      spaces: this.plan.spaces.flatMap((s) => (s === kept ? [space] : gone.has(s.id) ? [] : [s.zoneId !== undefined && gone.has(s.zoneId) ? { ...s, zoneId: space.id } : s])),
    };
    if (space.zoneId !== undefined && this.plan.spaces.some((s) => s.zoneId === space.id)) {
      const { zoneId } = space;
      this.plan = { ...this.plan, spaces: this.plan.spaces.map((s) => (s.zoneId === space.id ? { ...s, zoneId } : s)) };
    }
    this.settle(gone, [space]);
    return space;
  }

  /** Finds new neighbours for everything that referred to spaces whose shape has changed. */
  settle(changed: ReadonlySet<string>, now: readonly Space[]): void {
    const nearest = (p: Point) => spaceAt(now, p, Infinity)?.id ?? null;
    const inside = (points: readonly Point[]) => points.map((p) => spaceAt(now, p)?.id).find((id) => id !== undefined) ?? null;
    const { plan } = this;
    const thickness = new Map(plan.walls.map((w) => [w.id, w.thicknessM.value]));
    const openings = plan.openings.flatMap((o): Opening[] => {
      if (!o.joins.some((id) => changed.has(id))) return [o];
      const joins = o.joins.map((id, side) => (changed.has(id) ? inside(besides(o.spanM, side, (thickness.get(o.wallId) ?? 0) / 2)) ?? nearest(middleOf(o.spanM)) ?? id : id)) as Joins;
      return joins[0] === joins[1] ? [] : [{ ...o, joins }];
    });
    const virtualBoundaries = plan.virtualBoundaries.flatMap((v): Boundary[] => {
      if (!v.joins.some((id) => changed.has(id))) return [v];
      // The neighbour can change along the line, at a corner of one of the new outlines.
      const corners = now.flatMap((s) => regionOf(s).flat());
      const parts: { line: Point[]; joins: Joins }[] = [];
      v.lineM.slice(1).forEach((b, i) => {
        const a = v.lineM[i] ?? b;
        const line = segment(a, b);
        const stops = [a, ...corners.filter((p) => distance(nearestOn(line, p), p) < ON_LINE_M).map((p) => nearestOn(line, p)).sort((p, q) => distance(a, p) - distance(a, q)), b];
        stops.slice(1).forEach((q, k) => {
          const p = stops[k] ?? q;
          if (distance(p, q) < ON_LINE_M) return;
          const joins = v.joins.map((id, side) => (changed.has(id) ? inside(besides([p, q], side, 0)) ?? nearest(middleOf([p, q])) ?? id : id)) as Joins;
          const last = parts[parts.length - 1];
          if (last && last.joins[0] === joins[0] && last.joins[1] === joins[1]) last.line.push(q);
          else parts.push({ line: [p, q], joins });
        });
      });
      const kept = parts.filter((p) => p.joins[0] !== p.joins[1]).sort((p, q) => pathLength(q.line) - pathLength(p.line));
      return kept.map((p, i) => ({ ...v, id: i === 0 ? v.id : this.take('V', 4), lineM: p.line.map(at).filter((c, k, list) => k === 0 || k === list.length - 1 || !onLine(list[k - 1], c, list[k + 1])), joins: p.joins }));
    });
    const move = <T extends { readonly spaceId: string; readonly positionM: readonly [number, number, number] }>(list: readonly T[]): T[] => list.map((e) => (
      changed.has(e.spaceId) ? { ...e, spaceId: nearest([e.positionM[0], e.positionM[1]]) ?? e.spaceId } : e
    ));
    this.plan = { ...plan, openings, virtualBoundaries, items: move(plan.items), sensors: move(plan.sensors) };
  }

  /** Lets openings that led outdoors lead into a space that was made there. */
  connect(space: Space): void {
    const thickness = new Map(this.plan.walls.map((w) => [w.id, w.thicknessM.value]));
    this.plan = {
      ...this.plan,
      openings: this.plan.openings.map((o) => {
        const joins = o.joins.map((id, side) => (id === OUTDOOR && besides(o.spanM, side, (thickness.get(o.wallId) ?? 0) / 2).some((p) => contains(regionOf(space), p)) ? space.id : id)) as Joins;
        return joins[0] === joins[1] || (joins[0] === o.joins[0] && joins[1] === o.joins[1]) ? o : { ...o, joins };
      }),
    };
  }
}

/** Gives elements other ids, everywhere they are named. */
export const renameIds = (plan: FloorPlan, names: ReadonlyMap<string, string>): FloorPlan => {
  if (names.size === 0) return plan;
  const to = (id: string) => names.get(id) ?? id;
  const all = <T extends { readonly id: string }>(list: readonly T[], more: (e: T) => Partial<T> = () => ({})): T[] => list.map((e) => ({ ...e, id: to(e.id), ...more(e) }));
  const joins = (e: { readonly joins: Joins }) => ({ joins: [to(e.joins[0]), to(e.joins[1])] as Joins });
  const inside = (e: { readonly spaceId: string }) => ({ spaceId: to(e.spaceId) });
  return {
    ...plan, spaces: all(plan.spaces, (s) => (s.zoneId === undefined ? {} : { zoneId: to(s.zoneId) })), walls: all(plan.walls), columns: all(plan.columns),
    openings: all(plan.openings, (o) => ({ ...joins(o), wallId: to(o.wallId) })), virtualBoundaries: all(plan.virtualBoundaries, joins),
    items: all(plan.items, inside), sensors: all(plan.sensors, inside),
  };
};

/** One place for every element, to find it again in another version of the plan. */
export const placesOf = (plan: FloorPlan): Map<string, Point> => new Map([
  ...plan.spaces.map((s) => [s.id, spotIn(s)] as const), ...plan.walls.map((w) => [w.id, middleOf(w.axisM)] as const),
  ...plan.columns.map((c) => [c.id, c.outlineM[0] ?? [0, 0]] as const), ...plan.openings.map((o) => [o.id, middleOf(o.spanM)] as const),
  ...plan.virtualBoundaries.map((v) => [v.id, middleOf([v.lineM[0] ?? [0, 0], v.lineM[v.lineM.length - 1] ?? [0, 0]])] as const),
  ...[...plan.items, ...plan.sensors].map((e) => [e.id, [e.positionM[0], e.positionM[1]]] as const),
]);

export const idsOf = (plan: FloorPlan): Set<string> => new Set([plan.spaces, plan.walls, plan.columns, plan.openings, plan.virtualBoundaries, plan.items, plan.sensors].flatMap((list) => list.map((e) => e.id)));
/** A place inside a space, away from its corners. */
export const spotIn = (space: Pick<Space, 'outlineM' | 'holesM'>): Point => labelSpot(regionOf(space)).at;
const shapeOf = (piece: Piece): Pick<Space, 'outlineM' | 'holesM'> => ({ outlineM: piece.outline.map(at), ...(piece.holes.length > 0 ? { holesM: piece.holes.map((h) => h.map(at)) } : {}) });
export const middleOf = ([a, b]: readonly [Point, Point]): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const pathLength = (line: readonly Point[]): number => line.slice(1).reduce((sum, p, i) => sum + distance(p, line[i] ?? p), 0);
const onLine = (a: Point | undefined, p: Point, b: Point | undefined): boolean => a !== undefined && b !== undefined && distanceTo(segment(a, b), p) < ON_LINE_M;

/** Places beside a line, nearest first: on its left for side 0, on its right for side 1. */
export const besides = ([a, b]: readonly [Point, Point], side: number, from: number): Point[] => {
  const length = lengthOf(segment(a, b)) || 1;
  const sign = side === 0 ? 1 : -1;
  const [nx, ny] = [(-(b[1] - a[1]) / length) * sign, ((b[0] - a[0]) / length) * sign];
  return BESIDE_M.flatMap((d) => [0.5, 0.25, 0.75].map((t): Point => [a[0] + (b[0] - a[0]) * t + nx * (from + d), a[1] + (b[1] - a[1]) * t + ny * (from + d)]));
};

/** A copy without some of its fields. */
export const without = <T extends object, K extends keyof T>(value: T, ...keys: readonly K[]): Omit<T, K> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !(keys as readonly string[]).includes(key))) as Omit<T, K>;
