import { describe, expect, it } from 'vitest';
import { FileError, readProject, writeProject } from '../../src/cad/edits/project-file.ts';
import { MATCH, matchAreas, reviewOf } from '../../src/cad/edits/review.ts';
import { change, currentPlan, discard, editsOf, findingsOf, historyOf, openSession, redo, revise, undo } from '../../src/cad/edits/session.ts';
import type { Session } from '../../src/cad/edits/session.ts';
import { recognize } from '../../src/cad/recognize/recognize.ts';
import type { RecognizeOptions } from '../../src/cad/recognize/recognize.ts';
import type { Profile } from '../../src/cad/profile/profile.ts';
import { floorPlanSchema, spaceAreaM2 } from '../../src/core/schema/index.ts';
import type { EditCommand, FloorPlan } from '../../src/core/schema/index.ts';
import { read } from './helpers.ts';
import { PROFILE_B, STYLE_B, factory } from './plan-builder.ts';
import type { PlanBuilder } from './plan-builder.ts';

const at = '2027-01-01T09:00:00+09:00';
const PROFILE: Profile = { ...PROFILE_B, layers: [...PROFILE_B.layers, { match: '^T-ZONE', category: 'boundary' }] };
const zone = (b: PlanBuilder, x0: number, y0: number, x1: number, y1: number) => b.polyline([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], 'T-ZONE');
/** The factory with areas the designer outlined: both offices, inspection with packing, and the materials store. */
const drawing = () => {
  const b = factory(STYLE_B);
  zone(b, 25.05, 16.05, 32, 23.85);
  zone(b, 32, 16.05, 39.85, 23.85);
  zone(b, 25.05, 10.05, 39.85, 16.05);
  return zone(b, 25.05, 0.15, 30.05, 10.05);
};
const find = async (b: PlanBuilder, options: Partial<RecognizeOptions> = {}) =>
  findingsOf(recognize(await read(b.build()), { profile: PROFILE, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: PROFILE.id }, ...options }));
const findings = await find(drawing());
const start = openSession(findings);
const edit = (s: Session, ...commands: readonly EditCommand[]) => commands.reduce((session, command) => change(session, command, at), s);
const id = (s: Session | FloorPlan, name: string) => {
  const found = ('plans' in s ? currentPlan(s) : s).spaces.find((e) => e.name.ko === name);
  if (!found) throw new Error(`no space ${name}`);
  return found.id;
};
const OFFICES = '설계팀 · 구매팀';
const SPLIT: EditCommand = { type: 'split', target: id(start, OFFICES), lineM: [[32, 18], [32, 22]] };
const review = (s: Session) => reviewOf(currentPlan(s), findings.tags, findings.notes);

describe('the list of things to check', () => {
  it('starts with what the recognition reports, the most important first', () => {
    expect(review(start).map((r) => r.code)).toEqual(['leak', 'shared-space', 'divided']);
    expect(review(start)[0]).toMatchObject({ metres: expect.closeTo(1, 2) as number });
    expect(review(start)[1]).toMatchObject({ target: id(start, OFFICES), text: OFFICES });
  });

  it('gets shorter when the user divides, confirms, changes or accepts', () => {
    const divided = edit(start, SPLIT);
    expect(review(divided).map((r) => r.code)).toEqual(['leak', 'divided']);
    const boundaries = currentPlan(divided).virtualBoundaries.filter((v) => v.status === 'auto').map((v) => v.id);
    expect(review(edit(divided, { type: 'status', targets: boundaries, status: 'confirmed' }))).toEqual([]);
    const [leak] = review(start);
    expect(review(edit(start, { type: 'dismiss', code: 'leak', atM: [...leak!.at] })).map((r) => r.code)).toEqual(['shared-space', 'divided']);
  });

  it('grows when a change leaves something open', () => {
    const more = edit(start, { type: 'split', target: id(start, '생산홀'), lineM: [[0, 20], [25, 20]] });
    expect(review(more).map((r) => r.code)).toEqual(['leak', 'shared-space', 'divided', 'unnamed-space']);
    const without = edit(start, { type: 'status', targets: [id(start, '제어실')], status: 'rejected' });
    expect(review(without).filter((r) => r.code === 'tag-without-space')).toMatchObject([{ text: '제어실' }]);
  });

  it('keeps notes about doors until a door is drawn there', () => {
    const notes = [{ code: 'door-without-wall' as const, at: [25, 5] as const, metres: 0.9 }, { code: 'rough-outline' as const, at: [28, 5] as const, target: id(start, '자재실') }];
    const codes = (s: Session) => reviewOf(currentPlan(s), [], notes).map((r) => r.code).filter((c) => c === 'door-without-wall' || c === 'rough-outline');
    expect(codes(start)).toEqual(['rough-outline', 'door-without-wall']);
    expect(codes(edit(start, { type: 'add-opening', kind: 'door', atM: [25, 5], widthM: 0.9 }))).toEqual(['rough-outline']);
    expect(codes(edit(start, { type: 'describe', target: id(start, '자재실'), ceilingHeightM: 4 }))).toEqual(['door-without-wall']);
  });
});

describe('areas the designer drew', () => {
  const matched = (s: Session) => matchAreas(currentPlan(s), findings.areas).map((m) => m.f1 >= MATCH);

  it('agree with the comparison of the recognition', () => {
    const { boundaries } = { boundaries: matchAreas(findings.base, findings.areas) };
    expect(findings.areas).toHaveLength(4);
    expect(boundaries.filter((b) => b.f1 >= MATCH)).toHaveLength(1);
    expect(boundaries.find((b) => b.f1 >= MATCH)?.spaceId).toBe(id(start, '자재실'));
  });

  it('all match after dividing along them, also where rooms are behind walls', () => {
    const fits = findings.areas.filter((_, i) => matched(start)[i] !== true).map((a): EditCommand => ({ type: 'fit', outlineM: a.outlineM.map(([x, y]) => [x, y]) }));
    // The second office is what the first division left over.
    expect(matched(edit(start, ...fits.slice(0, 1), ...fits.slice(2)))).toEqual([true, true, true, true]);
  });

  it('do not match when most of their floor belongs to no space', () => {
    const out = edit(start, { type: 'status', targets: [id(start, '자재실')], status: 'rejected' });
    expect(matched(out)).toEqual([false, false, false, false]);
    expect(matchAreas(currentPlan(out), findings.areas).find((_, i) => matched(start)[i])).toEqual({ spaceId: null, f1: 0 });
  });
});

describe('undo and files', () => {
  const session = edit(start, SPLIT, { type: 'describe', target: id(start, '자재실'), ceilingHeightM: 3.4 }, { type: 'dismiss', code: 'leak', atM: [27.5, 0.2] });

  it('goes back step by step and forward again', () => {
    const back = undo(undo(session));
    expect(currentPlan(back).spaces.map((s) => s.name.ko)).toContain('설계팀');
    expect(currentPlan(undo(back))).toBe(start.plans[0]);
    expect(undo(start)).toBe(start);
    expect(currentPlan(redo(redo(back)))).toEqual(currentPlan(session));
    expect(redo(session)).toBe(session);
    // A new change ends what could be made again, and does not reuse its ids.
    const other = edit(undo(undo(undo(session))), SPLIT);
    expect(other.undone).toEqual([]);
    expect(editsOf(other)[0]?.created.map((c) => c.id)).not.toEqual(editsOf(session)[0]?.created.map((c) => c.id));
  });

  it('keeps every change in a file and can still undo after opening it', () => {
    const text = writeProject(session);
    const opened = readProject(text);
    expect(opened.aside).toEqual([]);
    expect(currentPlan(opened)).toEqual(currentPlan(session));
    expect(opened.findings).toEqual(JSON.parse(JSON.stringify(findings)));
    expect(writeProject(opened)).toBe(text);
    expect(currentPlan(undo(undo(undo(opened))))).toEqual(findings.base);
  });

  it('opens a plan without a history and refuses other files', () => {
    expect(currentPlan(readProject(JSON.stringify(findings.base)))).toEqual(findings.base);
    const reason = (text: string) => {
      try {
        readProject(text);
      } catch (error) {
        if (error instanceof FileError) return error.problem;
      }
      return null;
    };
    expect(reason('{')).toBe('not-json');
    expect(reason('[1]')).toBe('unknown');
    expect(reason('null')).toBe('unknown');
    expect(reason('{"spaces":[],"walls":[]}')).toBe('invalid');
    expect(reason(writeProject(session).replace('"retired":[]', '"retired":0'))).toBe('invalid');
  });

  it('writes no file with a broken plan', () => {
    const [space] = start.plans[0].spaces;
    expect(() => writeProject({ ...start, plans: [{ ...start.plans[0], spaces: [space!, space!] }] })).toThrow(FileError);
  });
});

describe('reading the drawing again', () => {
  const edited = edit(start, SPLIT, { type: 'describe', target: id(start, '자재실'), number: '107', name: { ko: '원료실' } }, { type: 'merge', targets: [id(start, '검사실'), id(start, '포장실')] });
  const origin = findings.base.transform!.originM;
  const valid = (s: Session) => { expect(floorPlanSchema.safeParse(currentPlan(s)).error).toBeUndefined(); };

  it('changes nothing for the same drawing', async () => {
    const { session, changed, changes } = revise(edited, await find(drawing(), { originM: origin }));
    expect([session.aside, changed]).toEqual([[], []]);
    expect(changes).toEqual([]);
    expect(currentPlan(session)).toEqual(currentPlan(edited));
  });

  it('keeps ids and changes when the building has changed elsewhere', async () => {
    // A new store in the hall, a wing in the west that moves the corner of the building, and one more window.
    const b = drawing().wall(18, 18, 25, 18.1).wall(18, 18, 18.1, 23.7).door({ from: [20, 18.05], to: [21, 18.05], side: 1 }).room({ number: '', name: '공구실', at: [22, 21] })
      .wall(-8, 0, 0, 0.3).wall(-8, 0, -7.7, 10).wall(-8, 9.7, 0, 10).room({ number: '', name: '창고', at: [-4, 5] }).window([39.85, 18], [39.85, 20]);
    const { session, changed, changes } = revise(edited, await find(b, { originM: origin }));
    valid(session);
    expect([session.aside, changed]).toEqual([[], []]);
    const plan = currentPlan(session);
    for (const name of ['원료실', '설계팀', '구매팀', '생산홀', '제어실', '전시실']) expect(id(plan, name)).toBe(id(edited, name));
    expect(plan.spaces.find((s) => s.name.ko === '원료실')).toMatchObject({ number: '107', status: 'edited' });
    expect(changes.map((c) => [c.kind, (c.after ?? c.before)?.name.ko]).sort()).toEqual([['added', '공구실'], ['added', '창고'], ['changed', '생산홀']]);
    const [hall] = changes.filter((c) => c.kind === 'changed');
    expect(spaceAreaM2(hall!.before!) - spaceAreaM2(hall!.after!)).toBeCloseTo(7 * 5.7, 1);
    // New elements never take an id that something else had.
    const ids = new Set(edited.plans.flatMap((p) => p.spaces.map((s) => s.id)));
    expect(changes.filter((c) => c.kind === 'added').some((c) => ids.has(c.id))).toBe(false);
  });

  it('lists what cannot be made again', async () => {
    // The offices now have a wall between them, so there is nothing to divide.
    const { session } = revise(edited, await find(drawing().wall(31.95, 16.1, 32.05, 23.7), { originM: origin }));
    valid(session);
    expect(session.aside.map((c) => [c.edit.command.type, c.problem])).toEqual([['split', 'no-division']]);
    // It is kept, also in the file, and made again when the drawing allows it. New changes do not take its number.
    const next = edit(session, { type: 'describe', target: id(session, '전시실'), ceilingHeightM: 5 });
    expect(historyOf(next).map((e) => e.id)).toEqual(['E0001', 'E0002', 'E0003', 'E0004']);
    const opened = readProject(writeProject(next));
    expect(opened.aside).toHaveLength(1);
    const back = revise(opened, await find(drawing(), { originM: origin }));
    expect(back.session.aside).toEqual([]);
    expect(currentPlan(back.session).spaces.map((s) => [s.id, s.name.ko]).sort()).toEqual(currentPlan(edited).spaces.map((s) => [s.id, s.name.ko]).sort());
    expect(discard(opened, 'E0001').aside).toEqual([]);
    expect(id(session, '원료실')).toBe(id(edited, '원료실'));
    expect(currentPlan(session).spaces.filter((s) => ['설계팀', '구매팀'].includes(s.name.ko)).map((s) => s.id).sort()).toEqual([id(edited, '설계팀'), id(edited, '구매팀')].sort());
  });

  it('gives everything its old id when a layer gets its old meaning again', async () => {
    const walls = PROFILE.layers.find((l) => l.category === 'wall')!;
    const without = await find(drawing(), { originM: origin, profile: { ...PROFILE, layers: [{ ...walls, category: 'ignore' }, ...PROFILE.layers] } });
    const blind = revise(edited, without).session;
    valid(blind);
    expect(currentPlan(blind).spaces.length).toBeLessThan(5);
    const { session } = revise(blind, await find(drawing(), { originM: origin }));
    valid(session);
    expect(session.aside).toEqual([]);
    const ids = (s: Session) => { const p = currentPlan(s); return [p.spaces.map((e) => [e.id, e.name.ko]), p.walls, p.openings, p.virtualBoundaries].map((l) => l.map((e) => JSON.stringify(e)).sort()); };
    expect(ids(session)).toEqual(ids(edited));
  });

  it('points out changes to spaces that look different now, and keeps the ids of what is gone unused', async () => {
    const smaller = drawing().wall(25.1, 20, 39.7, 20.1).room({ number: '', name: '창고', at: [27, 22] });
    const { session, changed } = revise(edited, await find(smaller, { originM: origin }));
    valid(session);
    expect(changed.map((e) => e.id)).toEqual(['E0001']);
    const again = revise(session, await find(drawing(), { originM: origin }));
    valid(again.session);
    const store = id(session, '창고');
    expect(again.session.findings.retired.map((r) => r.id)).toContain(store);
    expect(again.changes.some((c) => c.id === store && c.kind === 'removed')).toBe(true);
    const next = edit(again.session, { type: 'split', target: id(again.session, '생산홀'), lineM: [[0, 20], [25, 20]] });
    expect(currentPlan(next).spaces.some((s) => s.id === store)).toBe(false);
  });
});
