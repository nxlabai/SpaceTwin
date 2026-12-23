import { describe, expect, it } from 'vitest';
import { applyEdit } from '../../src/cad/edits/apply.ts';
import type { ApplyOptions } from '../../src/cad/edits/apply.ts';
import { EditError } from '../../src/cad/edits/draft.ts';
import { recognize } from '../../src/cad/recognize/recognize.ts';
import { floorPlanSchema, spaceAreaM2 } from '../../src/core/schema/index.ts';
import type { EditCommand, FloorPlan } from '../../src/core/schema/index.ts';
import type { Point } from '../../src/core/geometry.ts';
import { read } from './helpers.ts';
import { PROFILE_B, STYLE_B, factory } from './plan-builder.ts';

const at = '2027-01-01T09:00:00+09:00';
const { plan, tags } = recognize(await read(factory(STYLE_B).build()), { profile: PROFILE_B, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: PROFILE_B.id } });
const named = (p: FloorPlan, name: string) => {
  const found = p.spaces.find((s) => s.name.ko === name);
  if (!found) throw new Error(`no space ${name} among ${p.spaces.map((s) => s.name.ko).join(', ')}`);
  return found;
};
const id = (name: string, p = plan) => named(p, name).id;
const area = (p: FloorPlan, name: string) => spaceAreaM2(named(p, name));
const total = (p: FloorPlan) => p.spaces.reduce((sum, s) => sum + spaceAreaM2(s), 0);
/** Applies a change and checks that the plan stays valid. */
const edit = (p: FloorPlan, command: EditCommand, options: Partial<ApplyOptions> = {}) => {
  const before = JSON.stringify(p);
  const after = applyEdit(p, command, { at, tags, ...options });
  expect(JSON.stringify(p)).toBe(before);
  expect(floorPlanSchema.parse(JSON.parse(JSON.stringify(after)))).toEqual(after);
  return after;
};
const problem = (p: FloorPlan, command: EditCommand) => {
  try {
    applyEdit(p, command, { at, tags });
  } catch (error) {
    if (error instanceof EditError) return error.problem;
    throw error;
  }
  return null;
};
const last = (p: FloorPlan) => p.edits[p.edits.length - 1]!;

// Coordinates below are those of `factory`; its outer wall starts at the origin.
const OFFICES = '설계팀 · 구매팀';

describe('dividing a space', () => {
  const split = edit(plan, { type: 'split', target: id(OFFICES), lineM: [[32, 18], [32, 22]] });

  it('takes the line to the walls and names the parts after the tags in them', () => {
    expect(area(split, '설계팀')).toBeCloseTo(6.9 * 7.6, 2);
    expect(area(split, '구매팀')).toBeCloseTo(7.7 * 7.6, 2);
    expect(total(split)).toBeCloseTo(total(plan), 4);
    expect(split.spaces.filter((s) => ['설계팀', '구매팀'].includes(s.name.ko)).map((s) => s.status)).toEqual(['edited', 'edited']);
  });

  it('keeps the id for the largest part and records what is new', () => {
    expect(id('구매팀', split)).toBe(id(OFFICES));
    const [design] = split.spaces.filter((s) => s.name.ko === '설계팀');
    expect(last(split)).toMatchObject({ id: 'E0001', at, deleted: [], created: [{ id: design?.id }, { id: 'V0003', atM: [expect.closeTo(32), expect.closeTo(19.9)] }] });
    expect(split.virtualBoundaries.find((v) => v.id === 'V0003')).toMatchObject({ status: 'edited', joins: [design?.id, id(OFFICES)] });
  });

  it('gives doors, windows and furniture to the part they are in', () => {
    const joined = (p: FloorPlan, name: string) => p.openings.filter((o) => o.joins.includes(id(name, p))).length;
    expect(joined(split, '설계팀')).toBe(1);
    expect(joined(split, '구매팀')).toBe(1);
    expect(joined(split, '설계팀') + joined(split, '구매팀')).toBe(joined(plan, OFFICES));
  });

  it('leaves a part without a tag for the user to name', () => {
    const more = edit(split, { type: 'split', target: id('구매팀', split), lineM: [[32, 21], [40, 21]] });
    const [fresh] = more.spaces.filter((s) => !split.spaces.some((o) => o.id === s.id));
    expect(fresh).toMatchObject({ status: 'auto', name: { ko: `공간 ${fresh!.id.slice(4)}` } });
    expect(fresh).not.toHaveProperty('number');
    expect(named(more, '구매팀').id).toBe(id(OFFICES));
  });

  it('divides a boundary that both parts touch', () => {
    // The passage between inspection and packing: 1.5 m wide at x = 32.05, from y = 12 to 13.5.
    const passage = plan.virtualBoundaries.find((v) => v.joins.includes(id('검사실')) && v.joins.includes(id('포장실')))!;
    const cut = edit(plan, { type: 'split', target: id('포장실'), lineM: [[32.1, 12.5], [39, 12.5]] });
    const now = cut.virtualBoundaries.filter((v) => v.joins.includes(id('검사실')));
    expect(now).toHaveLength(2);
    expect(now.map((v) => Math.abs(v.lineM[0]![1] - v.lineM[1]![1])).sort()).toEqual([expect.closeTo(0.5, 3), expect.closeTo(1, 3)]);
    expect(now.some((v) => v.id === passage.id)).toBe(true);
  });

  it('refuses a line that divides nothing', () => {
    expect(problem(plan, { type: 'split', target: id('제어실'), lineM: [[0, 0], [1, 1]] })).toBe('no-division');
    expect(problem(plan, { type: 'split', target: 'L01-X', lineM: [[0, 0], [1, 1]] })).toBe('missing');
  });
});

describe('joining spaces', () => {
  it('undoes a division', () => {
    const split = edit(plan, { type: 'split', target: id(OFFICES), lineM: [[32, 18], [32, 22]] });
    const joined = edit(split, { type: 'merge', targets: [id('설계팀', split), id('구매팀', split)] });
    expect(joined.spaces).toHaveLength(plan.spaces.length);
    expect(joined.virtualBoundaries).toEqual(plan.virtualBoundaries);
    expect(total(joined)).toBeCloseTo(total(plan), 4);
    expect(last(joined)).toMatchObject({ created: [], deleted: [expect.any(String), 'V0003'] });
    // The id of the space that went is not used again.
    const again = edit(joined, { type: 'split', target: joined.spaces.find((s) => s.name.ko === '설계팀' || s.name.ko === '구매팀')!.id, lineM: [[32, 18], [32, 22]] });
    expect(last(again).created.map((c) => c.id).filter((c) => last(joined).deleted.includes(c))).toEqual([]);
  });

  it('refuses spaces behind a wall, which can be grouped instead', () => {
    const targets = [id('자재실'), id('전시실')];
    expect(problem(plan, { type: 'merge', targets })).toBe('apart');
    const grouped = edit(plan, { type: 'group', targets });
    expect(named(grouped, '자재실').zoneId).toBe(id('전시실'));
    expect(problem(grouped, { type: 'group', targets })).toBe('nothing');
    const more = edit(grouped, { type: 'group', targets: [id('전시실'), id('생산홀')] });
    expect(more.spaces.filter((s) => s.zoneId === id('생산홀'))).toHaveLength(2);
    expect(edit(more, { type: 'ungroup', targets: [id('생산홀')] }).spaces).toEqual(plan.spaces);
    expect(problem(plan, { type: 'ungroup', targets })).toBe('nothing');
  });

  it('keeps a group when its head is joined with another space', () => {
    const grouped = edit(plan, { type: 'group', targets: [id('포장실'), id('제어실')] });
    const joined = edit(grouped, { type: 'merge', targets: [id('검사실'), id('포장실')] });
    expect(joined.spaces.find((s) => s.id === id('제어실'))?.zoneId).toBe(id('검사실'));
  });
});

describe('walls and openings', () => {
  it('joins the spaces of a wall that is taken away', () => {
    const wall = plan.walls.find((w) => w.axisM.every(([x]) => Math.abs(x - 32.05) < 0.01) && w.axisM[0][1] > 9)!;
    const open = edit(plan, { type: 'remove-wall', target: wall.id });
    // Both rooms and the place of the wall. The part of the wall on the other side of the passage is a wall of its own.
    expect(open.spaces).toHaveLength(plan.spaces.length - 1);
    expect(total(open) - total(plan)).toBeCloseTo(Math.abs(wall.axisM[1][1] - wall.axisM[0][1]) * 0.1, 2);
    expect(open.virtualBoundaries.some((v) => v.joins.includes(id('포장실')))).toBe(false);
    expect(last(open).deleted).toContain(wall.id);
  });

  it('fills the place of a wall that stands in one room', () => {
    const with2 = edit(plan, { type: 'add-wall', lineM: [[3, 1], [3, 3]], thicknessM: 0.2 });
    const wall = with2.walls[with2.walls.length - 1]!;
    // The lower end was inside the room, and so was the upper one: both go on to the outline.
    expect(wall.axisM.map((p) => p[1])).toEqual([expect.closeTo(0.3, 3), expect.closeTo(23.7, 3)]);
    const without = edit(with2, { type: 'remove-wall', target: wall.id });
    expect(total(without)).toBeCloseTo(total(plan), 2);
    expect(without.spaces).toHaveLength(plan.spaces.length);
  });

  it('divides a room with a wall and puts a door into it', () => {
    const divided = edit(plan, { type: 'add-wall', lineM: [[0.3, 9], [25, 9]], thicknessM: 0.1 });
    expect(divided.spaces).toHaveLength(plan.spaces.length + 1);
    expect(total(plan) - total(divided)).toBeCloseTo(24.7 * 0.1, 2);
    const wall = divided.walls[divided.walls.length - 1]!;
    expect(wall).toMatchObject({ id: expect.stringMatching(/^W\d{4}$/) as string, thicknessM: { basis: 'user', value: 0.1 }, heightM: { basis: 'assumed' } });
    const door = edit(divided, { type: 'add-opening', kind: 'door', atM: [20, 9.3], widthM: 0.9 });
    const added = door.openings[door.openings.length - 1]!;
    expect(added).toMatchObject({ kind: 'door', wallId: wall.id, status: 'edited' });
    expect(new Set(added.joins)).toEqual(new Set([id('생산홀', divided), last(divided).created.find((c) => c.id.startsWith('L01-'))!.id]));
    expect(Math.abs(added.spanM[1][0] - added.spanM[0][0])).toBeCloseTo(0.9, 6);
    expect(problem(door, { type: 'add-opening', kind: 'window', atM: [20.5, 9], widthM: 0.9 })).toBe('no-room');
    expect(edit(door, { type: 'remove-opening', target: added.id }).openings).toEqual(divided.openings);
  });

  it('says why an opening does not fit', () => {
    expect(problem(plan, { type: 'add-opening', kind: 'door', atM: [18, 6], widthM: 0.9 })).toBe('no-wall');
    expect(problem(plan, { type: 'add-opening', kind: 'door', atM: [10.05, 11.5], widthM: 9 })).toBe('no-room');
    const stub = edit(plan, { type: 'add-wall', lineM: [[3, 0], [3, 3]], thicknessM: 0.2 });
    const wall = stub.walls[stub.walls.length - 1]!;
    expect(problem(edit(stub, { type: 'status', targets: [wall.id], status: 'rejected' }), { type: 'add-opening', kind: 'door', atM: [3, 5], widthM: 0.9 })).toBe('no-wall');
    expect(problem(plan, { type: 'remove-opening', target: 'D9999' })).toBe('missing');
    expect(problem(plan, { type: 'remove-wall', target: 'W9999' })).toBe('missing');
    expect(problem(plan, { type: 'add-wall', lineM: [[60, 60], [60, 60.01]], thicknessM: 0.1 })).toBe('too-small');
  });
});

describe('spaces of the designer', () => {
  it('divides open floor along an outline', () => {
    // The left office of the two, drawn on the middle of the walls.
    const fitted = edit(plan, { type: 'fit', outlineM: [[25.05, 16.05], [32, 16.05], [32, 23.85], [25.05, 23.85]] });
    expect(area(fitted, '설계팀')).toBeCloseTo(6.9 * 7.6, 2);
    expect(fitted.spaces).toHaveLength(plan.spaces.length + 1);
    expect(fitted.spaces.some((s) => s.zoneId !== undefined)).toBe(false);
  });

  it('groups rooms that stand in one outline', () => {
    const outlineM: [number, number][] = [[25.05, 10.05], [39.85, 10.05], [39.85, 16.05], [25.05, 16.05]];
    const fitted = edit(plan, { type: 'fit', outlineM });
    expect(fitted.spaces).toHaveLength(plan.spaces.length);
    expect(named(fitted, '검사실').zoneId).toBe(id('포장실'));
    expect(problem(fitted, { type: 'fit', outlineM })).toBe('nothing');
    expect(problem(plan, { type: 'fit', outlineM: [[60, 0], [61, 0], [61, 1]] })).toBe('nothing');
    expect(problem(plan, { type: 'fit', outlineM: [[0, 0], [0.1, 0], [0.1, 0.1]] })).toBe('too-small');
  });

  it('takes a room out of a group that reaches beyond the outline', () => {
    const grouped = edit(plan, { type: 'group', targets: [id('자재실'), id('전시실'), id('제어실')] });
    const fitted = edit(grouped, { type: 'fit', outlineM: [[25.05, 0.15], [30.05, 0.15], [30.05, 10.05], [25.05, 10.05]] });
    expect(named(fitted, '자재실').zoneId).toBeUndefined();
    expect(named(fitted, '제어실').zoneId).toBe(id('전시실'));
    // Also when the room was the one that stood for the group.
    const other = edit(grouped, { type: 'fit', outlineM: [[31, 0.15], [39.85, 0.15], [39.85, 10.05], [32, 10.05], [32, 0.15]].slice(1) as [number, number][] });
    expect(named(other, '전시실').zoneId).toBeUndefined();
    expect(named(other, '제어실').zoneId).toBe(id('자재실'));
  });

  it('makes a space of floor that has none, and leads the doors into it', () => {
    const outside = plan.openings.find((o) => o.joins.includes('outdoor') && o.kind === 'shutter')!;
    const yard = edit(plan, { type: 'add-space', outlineM: [[-6, 3], [2, 3], [2, 9], [-6, 9]] });
    const [space] = yard.spaces.filter((s) => !plan.spaces.includes(s));
    expect(spaceAreaM2(space!)).toBeCloseTo(36, 1);
    expect(space).toMatchObject({ status: 'edited', ceilingHeightM: { basis: 'assumed' } });
    expect(yard.openings.find((o) => o.id === outside.id)?.joins).toContain(space!.id);
    expect(problem(plan, { type: 'add-space', outlineM: [[3, 3], [4, 3], [4, 4], [3, 4]] })).toBe('too-small');
  });
});

describe('descriptions and states', () => {
  it('changes only what is given and marks heights as entered', () => {
    const one = edit(plan, { type: 'describe', target: id('자재실'), number: '107', name: { ko: '원료실', en: 'Raw materials' }, ceilingHeightM: 3.4, spaceType: 'storage' });
    expect(named(one, '원료실')).toMatchObject({ number: '107', name: { en: 'Raw materials' }, ceilingHeightM: { basis: 'user', value: 3.4 }, spaceType: 'storage', status: 'edited', id: id('자재실') });
    expect(problem(one, { type: 'describe', target: id('제어실'), number: '107' })).toBe('number-taken');
    const two = edit(one, { type: 'describe', target: id('자재실'), number: null });
    expect(named(two, '원료실')).not.toHaveProperty('number');
    expect(named(two, '원료실').ceilingHeightM).toEqual({ basis: 'user', value: 3.4 });
  });

  it('confirms and excludes elements, and does not bring back a space whose floor is taken', () => {
    const out = edit(plan, { type: 'status', targets: [id('제어실')], status: 'rejected' });
    expect(edit(out, { type: 'status', targets: [id('제어실')], status: 'confirmed' }).spaces.find((s) => s.id === id('제어실'))?.status).toBe('confirmed');
    const taken = edit(out, { type: 'add-space', outlineM: [[10.2, 10.2], [13, 10.2], [13, 12.5], [10.2, 12.5]] });
    expect(problem(taken, { type: 'status', targets: [id('제어실')], status: 'auto' })).toBe('overlap');
    expect(problem(plan, { type: 'status', targets: ['X'], status: 'confirmed' })).toBe('missing');
  });

  it('decides about every placement of a block at once', async () => {
    const box: (readonly [Point, Point])[] = [[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [0, 1]], [[0, 1], [0, 0]]];
    const drawing = factory(STYLE_B).blockOf('BOX', 'F-01', box, [{ at: [2, 2] }, { at: [5, 2] }, { at: [27, 18] }]);
    const furnished = recognize(await read(drawing.build()), { profile: PROFILE_B, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: PROFILE_B.id } }).plan;
    const { definitionId } = furnished.items[0]!;
    const machines = edit(furnished, { type: 'classify', definitionId, category: 'equipment' });
    expect(machines.items.map((i) => i.category)).toEqual(['equipment', 'equipment', 'equipment']);
    expect(problem(machines, { type: 'classify', definitionId, category: 'equipment' })).toBe('nothing');
    const none = edit(machines, { type: 'classify', definitionId, category: null });
    expect(none.items).toEqual([]);
    expect(problem(none, { type: 'classify', definitionId, category: null })).toBe('missing');
    // Furniture goes with the floor it stands on.
    const split = edit(furnished, { type: 'split', target: id('생산홀'), lineM: [[3.5, 0], [3.5, 24]] });
    expect(new Set(split.items.filter((i) => i.positionM[0] < 25).map((i) => i.spaceId)).size).toBe(2);
  });
});

it('stays valid and keeps the floor area through many changes, and gives the same plan when they are repeated', () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const place = (): [number, number] => [random() * 40, random() * 24];
  let current = plan;
  let done = 0;
  for (let k = 0; k < 75; k += 1) {
    const target = current.spaces[Math.floor(random() * current.spaces.length)]!;
    const boundary = current.virtualBoundaries.filter((v) => !v.joins.includes('outdoor'))[Math.floor(random() * 4)];
    const command: EditCommand = k % 3 === 0 && boundary ? { type: 'merge', targets: [...boundary.joins] }
      : k % 3 === 1 ? { type: 'split', target: target.id, lineM: k % 2 === 0 ? [place(), place()] : [place(), place(), place()] }
        : { type: 'fit', outlineM: [place(), place(), place()] };
    const error = problem(current, command);
    if (error !== null) continue;
    current = applyEdit(current, command, { at, tags });
    if (done % 5 === 0) expect(floorPlanSchema.safeParse(current).error).toBeUndefined();
    expect(total(current)).toBeCloseTo(total(plan), 1);
    done += 1;
  }
  expect(floorPlanSchema.parse(current)).toEqual(current);
  expect(done).toBeGreaterThan(20);
  let again = plan;
  for (const e of current.edits) again = applyEdit(again, e.command, { at: e.at, tags, record: e });
  expect(again).toEqual(current);
});
