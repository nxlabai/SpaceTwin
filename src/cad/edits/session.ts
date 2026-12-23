import { areaWithHolesM2, contains, sharedAreaM2 } from '../../core/geometry.ts';
import type { Point } from '../../core/geometry.ts';
import type { Edit, EditCommand, FloorPlan, Space } from '../../core/schema/index.ts';
import type { Recognition, ReviewItem } from '../recognize/recognize.ts';
import { boxOf, distance } from '../recognize/segments.ts';
import type { RoomTag } from '../recognize/tags.ts';
import { applyEdit } from './apply.ts';
import { EditError, idsOf, placesOf, regionOf, renameIds, shown } from './draft.ts';
import type { EditProblem } from './draft.ts';
import { lastingNotes } from './review.ts';
import type { DrawnArea } from './review.ts';

/** What a drawing gave, before any change by the user. */
export interface Findings {
  readonly base: FloorPlan;
  readonly tags: readonly RoomTag[];
  /** Things the recognition was unsure about. */
  readonly notes: readonly ReviewItem[];
  readonly areas: readonly DrawnArea[];
  /** Elements that earlier versions of the drawing had, and where. Their ids are never given to anything else. */
  readonly retired: Edit['created'];
  /** Rules for this drawing, as the user would write them in a file. */
  readonly profile?: unknown;
}

/** A plan with its history. Every version since the recognition is kept, so that each change can be undone. */
export interface Session {
  readonly findings: Findings;
  /** From the recognised plan to the current one. */
  readonly plans: readonly [FloorPlan, ...FloorPlan[]];
  /** Changes that were undone, the next to be made again last. */
  readonly undone: readonly Edit[];
  /** Changes that this version of the drawing does not allow. They are kept, because the next version may. */
  readonly aside: readonly Conflict[];
}

export const findingsOf = ({ plan, tags, review, boundaries }: Pick<Recognition, 'plan' | 'tags' | 'review' | 'boundaries'>, profile?: unknown): Findings => ({
  base: plan, tags, notes: lastingNotes(review), areas: boundaries.map(({ outlineM, areaM2, freeM2 }) => ({ outlineM, areaM2, freeM2 })), retired: [],
  ...(profile === undefined ? {} : { profile }),
});

/** Change that could not be made again. */
export interface Conflict {
  readonly edit: Edit;
  readonly problem: EditProblem;
}
/** Every change of the user in the order it was made, also those that are set aside. */
export const historyOf = (session: Session): Edit[] => {
  const order = (e: Edit) => Number(/\d+$/.exec(e.id)?.[0] ?? 0);
  return [...editsOf(session), ...session.aside.map((c) => c.edit)].sort((a, b) => order(a) - order(b));
};
/** Gives up a change that was set aside. */
export const discard = (session: Session, id: string): Session => ({ ...session, aside: session.aside.filter((c) => c.edit.id !== id) });

/** Ids that nothing new may have. */
const reservedIn = ({ findings, undone, aside }: Session): string[] => [
  ...findings.retired.map((r) => r.id), ...undone.flatMap((e) => e.created.map((c) => c.id)), ...aside.flatMap(({ edit }) => [edit.id, ...edit.created.map((c) => c.id), ...edit.deleted]),
];

export const currentPlan = ({ plans }: Session): FloorPlan => plans[plans.length - 1] ?? plans[0];
export const editsOf = (session: Session): readonly Edit[] => currentPlan(session).edits.slice(session.plans[0].edits.length);

/** Makes recorded changes again, each on the result of the one before. */
export const openSession = (findings: Findings, edits: readonly Edit[] = []): Session => {
  const plans: [FloorPlan, ...FloorPlan[]] = [findings.base];
  const aside: Conflict[] = [];
  const reserved = [...findings.retired.map((r) => r.id), ...edits.flatMap((e) => [...e.created.map((c) => c.id), ...e.deleted])];
  for (const edit of edits) {
    try {
      plans.push(applyEdit(plans[plans.length - 1] ?? findings.base, edit.command, { tags: findings.tags, at: edit.at, record: edit, reserved }));
    } catch (error) {
      if (!(error instanceof EditError)) throw error;
      aside.push({ edit, problem: error.problem });
    }
  }
  return { findings, plans, undone: [], aside };
};

/** Makes one change. Throws an `EditError` when it is not possible. */
export const change = (session: Session, command: EditCommand, at: string): Session => ({
  ...session,
  plans: [...session.plans, applyEdit(currentPlan(session), command, { tags: session.findings.tags, at, reserved: reservedIn(session) })],
  undone: [],
});

export const undo = (session: Session): Session => {
  const [first, ...rest] = session.plans;
  const edit = currentPlan(session).edits.at(-1);
  return rest.length === 0 || !edit ? session : { ...session, plans: [first, ...rest.slice(0, -1)], undone: [...session.undone, edit] };
};

export const redo = (session: Session): Session => {
  const edit = session.undone.at(-1);
  if (!edit) return session;
  const plan = applyEdit(currentPlan(session), edit.command, { tags: session.findings.tags, at: edit.at, record: edit, reserved: reservedIn(session) });
  return { ...session, plans: [...session.plans, plan], undone: session.undone.slice(0, -1) };
};

const groupBy = <T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const own = groups.get(key(item));
    if (own) own.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
};

/** Agreement of two shapes, 0 to 1. */
const agreement = (a: Space, b: Space): number => {
  const [m, n] = [boxOf(a.outlineM), boxOf(b.outlineM)];
  if (m[0] >= n[2] || n[0] >= m[2] || m[1] >= n[3] || n[1] >= m[3]) return 0;
  const [p, q] = [regionOf(a), regionOf(b)];
  return (2 * sharedAreaM2(p, q)) / (areaWithHolesM2(a.outlineM, a.holesM) + areaWithHolesM2(b.outlineM, b.holesM));
};
const samePath = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean => a !== undefined && b !== undefined && a.length === b.length && a.every((h, i) => h === b[i]);
const SAME_SHAPE = 0.98;

/** Which element of the old plan each element of the new one is, by id. */
const sameElements = (previous: Session, base: FloorPlan): Map<string, string> => {
  const old = previous.plans[0];
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const pair = (now: string, before: string) => {
    if (names.has(now) || taken.has(before)) return;
    names.set(now, before);
    taken.add(before);
  };
  const rivals = (a: Space, b: Space) => a.number !== undefined && b.number !== undefined && a.number !== b.number;
  const inSpace = `${base.level.id}-`;
  const made = new Set(historyOf(previous).flatMap((e) => e.created.map((c) => c.id)));
  const back = previous.findings.retired;
  // Ids that a change made come second: the change will be made again, and needs its id and the space it divided.
  for (const allowed of [(id: string) => !made.has(id), () => true]) {
    const open = (list: readonly Space[]) => list.filter((o) => allowed(o.id) && !taken.has(o.id));
    // The room number comes first, also one that the user gave. Then the same shape, the same tag in the drawing, the nearest shape.
    for (const spaces of [old.spaces, currentPlan(previous).spaces]) {
      for (const s of base.spaces) {
        const twin = s.number === undefined ? undefined : open(spaces).find((o) => o.number === s.number);
        if (twin) pair(s.id, twin.id);
      }
    }
    // A part that the user divided off can be a room of its own in the new drawing, so both versions count.
    const alike = (least: number) => {
      for (const spaces of [old.spaces, currentPlan(previous).spaces]) {
        base.spaces.flatMap((s) => (names.has(s.id) ? [] : open(spaces).filter((o) => !rivals(o, s)).map((o) => ({ s, o, f1: agreement(s, o) }))))
          .filter((c) => c.f1 >= least).sort((x, y) => y.f1 - x.f1).forEach(({ s, o }) => { pair(s.id, o.id); });
      }
    };
    alike(0.95);
    for (const s of base.spaces) {
      const twins = open(old.spaces).filter((o) => samePath(o.sourceRef, s.sourceRef) && !rivals(o, s));
      if (twins.length === 1 && twins[0]) pair(s.id, twins[0].id);
    }
    alike(0.5);
    // What an earlier version had in this place has come back, for example after a layer got its old meaning again.
    for (const s of base.spaces) {
      const [one, other] = names.has(s.id) ? [] : back.filter((r) => allowed(r.id) && !taken.has(r.id) && r.id.startsWith(inSpace) && contains(regionOf(s), r.atM));
      if (one && !other) pair(s.id, one.id);
    }
  }

  const [was, is] = [placesOf(old), placesOf(base)];
  type Element = { readonly id: string; readonly sourceRef?: string[] | undefined };
  const near = <T extends Element>(before: readonly T[], now: readonly T[], reach: number, fits: (a: T, b: T) => boolean) => {
    // Plans have thousands of items, so only neighbours are compared.
    const cell = ([x, y]: Point, dx = 0, dy = 0) => `${String(Math.floor(x / reach) + dx)},${String(Math.floor(y / reach) + dy)}`;
    const cells = groupBy(before, (b) => cell(was.get(b.id) ?? [Infinity, 0]));
    now.flatMap((n) => {
      const place = is.get(n.id) ?? [0, 0];
      return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => cells.get(cell(place, dx, dy)) ?? [])).flatMap((b) => {
        const gap = distance(was.get(b.id) ?? [Infinity, 0], place);
        return gap <= reach && fits(b, n) ? [{ n, b, gap }] : [];
      });
    }).sort((p, q) => p.gap - q.gap).forEach(({ n, b }) => { pair(n.id, b.id); });
    // What was moved still comes from the same object, as long as only one element does.
    const paths = (list: readonly T[]) => groupBy(list, (e) => e.sourceRef?.join('/') ?? '');
    const [first, second] = [paths(before), paths(now)];
    for (const [ref, [n, more]] of second) {
      const [b, other] = first.get(ref) ?? [];
      if (ref !== '' && n && !more && b && !other && !names.has(n.id) && fits(b, n)) pair(n.id, b.id);
    }
  };
  near(old.walls, base.walls, 0.15, () => true);
  near(old.columns, base.columns, 0.3, () => true);
  near(old.openings, base.openings, 0.15, (a, b) => a.kind === b.kind);
  near(old.virtualBoundaries, base.virtualBoundaries, 0.3, () => true);
  near(old.items, base.items, 0.1, (a, b) => a.definitionId === b.definitionId);

  for (const [id, place] of is) {
    if (names.has(id) || id.startsWith(inSpace)) continue;
    const [one] = back.filter((r) => r.id[0] === id[0] && !made.has(r.id) && !taken.has(r.id) && distance(r.atM, place) < 0.05);
    if (one) pair(id, one.id);
  }
  return names;
};

/** Difference between two versions of a space, for the table after a revised drawing was read. */
export interface SpaceChange {
  readonly id: string;
  readonly kind: 'added' | 'removed' | 'changed';
  readonly before?: Space;
  readonly after?: Space;
}

export const compareSpaces = (before: FloorPlan, after: FloorPlan): SpaceChange[] => {
  const [old, now] = [new Map(shown(before).map((s) => [s.id, s])), new Map(shown(after).map((s) => [s.id, s]))];
  return [
    ...[...now.values()].flatMap((s): SpaceChange[] => {
      const o = old.get(s.id);
      if (!o) return [{ id: s.id, kind: 'added', after: s }];
      const same = o.number === s.number && o.name.ko === s.name.ko && o.ceilingHeightM.value === s.ceilingHeightM.value && (o.outlineM === s.outlineM || agreement(o, s) >= 0.995);
      return same ? [] : [{ id: s.id, kind: 'changed', before: o, after: s }];
    }),
    ...[...old.values()].filter((s) => !now.has(s.id)).map((s): SpaceChange => ({ id: s.id, kind: 'removed', before: s })),
  ];
};

/** Commands that depend on the shape of the spaces they name. */
const shapedBy = (command: EditCommand): readonly string[] => (command.type === 'split' ? [command.target] : command.type === 'merge' ? command.targets : []);

/**
 * Takes over a new recognition: of the same drawing with other rules, or of a revised drawing. Everything that is
 * still there keeps its id, then the changes of the user are made again. `changed` lists those that were made to a
 * space with another shape.
 */
export const revise = (previous: Session, findings: Findings): { readonly session: Session; readonly changed: readonly Edit[]; readonly changes: readonly SpaceChange[] } => {
  const names = sameElements(previous, findings.base);
  const edits = historyOf(previous);
  const places = new Map([...previous.findings.retired, ...edits.flatMap((e) => e.created)].map((r) => [r.id, r.atM] as const));
  for (const [id, [x, y]] of placesOf(previous.plans[0])) places.set(id, [x, y]);
  const ever = new Set(places.keys());
  const used = new Set([...ever, ...idsOf(findings.base)]);
  for (const id of idsOf(findings.base)) {
    if (names.has(id) || !ever.has(id)) continue;
    // Serial numbers go on counting. A room number stays readable and gets a number of its own behind it.
    const [, head, digits] = /^(.*-S|[A-Z])(\d+)$/.exec(id) ?? [];
    let n = Number(digits ?? 1);
    let next = id;
    while (used.has(next)) {
      n += 1;
      next = head === undefined || digits === undefined ? `${id}-${String(n)}` : `${head}${String(n).padStart(digits.length, '0')}`;
    }
    used.add(next);
    names.set(id, next);
  }
  const base = renameIds(findings.base, names);
  const present = idsOf(base);
  const notes = findings.notes.map((n) => (n.target === undefined ? n : { ...n, target: names.get(n.target) ?? n.target }));
  const session = openSession({ ...findings, base, notes, retired: [...places].filter(([id]) => !present.has(id)).map(([id, atM]) => ({ id, atM })) }, edits);
  const old = new Map(previous.plans[0].spaces.map((s) => [s.id, s]));
  const reshaped = new Set(base.spaces.filter((s) => {
    const o = old.get(s.id);
    return o && agreement(o, s) < SAME_SHAPE;
  }).map((s) => s.id));
  return {
    session,
    changed: editsOf(session).filter((e) => shapedBy(e.command).some((id) => reshaped.has(id))),
    changes: compareSpaces(currentPlan(previous), currentPlan(session)),
  };
};
