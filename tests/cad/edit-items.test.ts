import { describe, expect, it } from 'vitest';
import { applyEdit } from '../../src/cad/edits/apply.ts';
import { EditError } from '../../src/cad/edits/draft.ts';
import { readProject, writeProject } from '../../src/cad/edits/project-file.ts';
import { change, currentPlan, openSession, redo, revise, undo } from '../../src/cad/edits/session.ts';
import { CATALOGUE, definitionOf } from '../../src/core/catalogue.ts';
import { mountM } from '../../src/core/item-model.ts';
import { floorPlanSchema, spaceAreaM2 } from '../../src/core/schema/index.ts';
import type { Findings } from '../../src/cad/edits/session.ts';
import type { EditCommand, FloorPlan } from '../../src/core/schema/index.ts';
import { floorLook, roomFinish, wallFinish } from '../../src/scene/finishes.ts';
import { blankFindings } from '../../src/presets/blank.ts';
import { exampleFindings } from './example-project.ts';

const at = '2027-01-01T09:00:00+09:00';
// As it comes from a file, which has no -0.
const findings = JSON.parse(JSON.stringify(await exampleFindings())) as Findings;
const plan = findings.base;
const edit = (p: FloorPlan, command: EditCommand) => {
  const before = JSON.stringify(p);
  const after = applyEdit(p, command, { at });
  expect(JSON.stringify(p)).toBe(before);
  expect(floorPlanSchema.parse(JSON.parse(JSON.stringify(after)))).toEqual(after);
  return after;
};
const problem = (p: FloorPlan, command: EditCommand) => {
  try {
    applyEdit(p, command, { at });
  } catch (error) {
    if (error instanceof EditError) return error.problem;
    throw error;
  }
  return null;
};
const named = (p: FloorPlan, name: string) => p.spaces.find((s) => s.name.ko === name)!;
const middle = (p: FloorPlan, name: string): [number, number] => {
  const { outlineM } = named(p, name);
  const [xs, ys] = [outlineM.map((q) => q[0]), outlineM.map((q) => q[1])];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const made = (p: FloorPlan) => p.edits.at(-1)!.created.map((c) => p.items.find((i) => i.id === c.id)!);
const room = middle(plan, '회의실-1');

describe('finishes', () => {
  const { id } = named(plan, '생산홀');

  it('the user chooses count as entered, not as estimated', () => {
    const next = edit(plan, { type: 'finish', targets: [id], finish: 'concrete' });
    expect(floorLook(named(next, '생산홀'))).toMatchObject({ finish: 'concrete', basis: 'user' });
    expect(floorLook(named(plan, '생산홀'))).toMatchObject({ finish: 'epoxy', basis: 'assumed' });
    // Whether the space was recognised right is another question.
    expect(named(next, '생산홀').status).toBe(named(plan, '생산홀').status);
  });

  it('go back to what the use suggests, as an estimate', () => {
    const next = edit(edit(plan, { type: 'finish', targets: [id], finish: 'concrete' }), { type: 'finish', targets: [id], finish: null });
    expect(floorLook(named(next, '생산홀'))).toMatchObject({ finish: 'epoxy', basis: 'assumed' });
  });

  it('of walls and floors can change together', () => {
    const [wall] = plan.walls;
    const next = edit(plan, { type: 'finish', targets: [wall!.id], finish: 'glass' });
    expect(wallFinish(next.walls[0]!)).toBe('glass');
    expect(next.walls[0]!.finish.basis).toBe('user');
    expect(wallFinish(wall!)).toBe('paint');
  });

  it('of the walls of a room belong to the room, and go back to those of each wall', () => {
    const next = edit(plan, { type: 'finish', part: 'walls', targets: [id], finish: 'panel' });
    expect(roomFinish(named(next, '생산홀'))).toBe('panel');
    expect(next.walls).toEqual(plan.walls);
    expect(named(next, '생산홀').floorFinish).toEqual(named(plan, '생산홀').floorFinish);
    expect(named(edit(next, { type: 'finish', part: 'walls', targets: [id], finish: null }), '생산홀')).not.toHaveProperty('wallFinish');
    // Both parts of a divided room keep them.
    const [x, y] = middle(plan, '생산홀');
    const divided = edit(next, { type: 'split', target: id, lineM: [[x, y], [x, y + 1]] });
    expect(divided.spaces.filter((s) => roomFinish(s) === 'panel')).toHaveLength(2);
  });

  it('that are there already, or of nothing, are refused', () => {
    expect(problem(plan, { type: 'finish', targets: [id], finish: null })).toBe('nothing');
    expect(problem(plan, { type: 'finish', targets: ['L01-S999'], finish: 'tile' })).toBe('missing');
    expect(problem(plan, { type: 'finish', part: 'walls', targets: [id], finish: null })).toBe('nothing');
    expect(problem(plan, { type: 'finish', part: 'walls', targets: [plan.walls[0]!.id], finish: 'wood' })).toBe('missing');
  });
});

describe('things from the catalogue', () => {
  it('stand where they were put, in the room there, with sizes marked as estimates', () => {
    const next = edit(plan, { type: 'add-item', model: 'sofa', placesM: [room], rotationDeg: 90 });
    const [sofa] = made(next);
    expect(sofa).toMatchObject({ status: 'edited', category: 'furniture', model: 'sofa', spaceId: named(plan, '회의실-1').id, rotationDeg: 90, widthM: 2.1, heightM: { basis: 'assumed', value: 0.75 } });
    expect(sofa).not.toHaveProperty('sourceRef');
    expect(next.shapes?.filter((s) => s.definitionId === definitionOf('sofa'))).toHaveLength(1);
    expect(edit(next, { type: 'add-item', model: 'sofa', placesM: [middle(plan, '식당')], rotationDeg: 0 }).shapes).toHaveLength(next.shapes!.length);
  });

  it.each(CATALOGUE.map((c) => c.id))('%s can be placed and taken away without a trace', (model) => {
    const next = edit(plan, { type: 'add-item', model, placesM: [room], rotationDeg: 0 });
    const after = edit(next, { type: 'remove-item', targets: made(next).map((i) => i.id) });
    expect(after.items).toEqual(plan.items);
    expect(after.shapes).toEqual(plan.shapes);
    // An id is never used twice.
    expect(made(edit(after, { type: 'add-item', model, placesM: [room], rotationDeg: 0 }))[0]!.id).not.toBe(made(next)[0]!.id);
  });

  it('are refused outside of the rooms and when unknown', () => {
    expect(problem(plan, { type: 'add-item', model: 'desk', placesM: [room, [-50, -50]], rotationDeg: 0 })).toBe('outside');
    expect(problem(plan, { type: 'add-item', model: 'spaceship', placesM: [room], rotationDeg: 0 })).toBe('missing');
  });
});

describe('items of the drawing', () => {
  const chair = plan.items.find((i) => i.category === 'furniture')!;

  it('move to another room and keep their place in the drawing', () => {
    const next = edit(plan, { type: 'edit-item', targets: [chair.id], atM: room, rotationDeg: 45 });
    const moved = next.items.find((i) => i.id === chair.id)!;
    expect(moved).toMatchObject({ status: 'edited', spaceId: named(plan, '회의실-1').id, positionM: [...room, 0], rotationDeg: 45, sourceRef: chair.sourceRef });
    expect(moved.heightM).toEqual(chair.heightM);
    expect(problem(plan, { type: 'edit-item', targets: [chair.id], atM: [-50, 0] })).toBe('outside');
  });

  it('take a name, a size and a height from the user', () => {
    const next = edit(plan, { type: 'edit-item', targets: [chair.id], name: { ko: '1호기' }, widthM: 2, heightM: 1.7 });
    expect(next.items.find((i) => i.id === chair.id)).toMatchObject({ name: { ko: '1호기' }, widthM: 2, depthM: chair.depthM, heightM: { basis: 'user', value: 1.7 } });
    expect(edit(next, { type: 'edit-item', targets: [chair.id], name: null }).items.find((i) => i.id === chair.id)).not.toHaveProperty('name');
    expect(problem(plan, { type: 'edit-item', targets: [chair.id ]})).toBe('nothing');
    expect(problem(plan, { type: 'edit-item', targets: [chair.id], fluxLm: 100 })).toBe('nothing');
  });

  it('get one height for all placements of a block, also those excluded', () => {
    const same = plan.items.filter((i) => i.definitionId === chair.definitionId);
    const excluded = edit(plan, { type: 'status', targets: [same[0]!.id], status: 'rejected' });
    const next = edit(excluded, { type: 'block-height', definitionId: chair.definitionId, heightM: 0.9 });
    const after = next.items.filter((i) => i.definitionId === chair.definitionId);
    expect(after.map((i) => i.heightM)).toEqual(same.map(() => ({ basis: 'user', value: 0.9 })));
    expect(after[0]!.status).toBe('rejected');
    expect(problem(next, { type: 'block-height', definitionId: chair.definitionId, heightM: 0.9 })).toBe('nothing');
  });

  it('move together, each into the room it comes to', () => {
    const two = edit(plan, { type: 'add-item', model: 'chair', placesM: [room, [room[0] + 0.6, room[1]]], rotationDeg: 0 });
    const targets = made(two).map((i) => i.id);
    const next = edit(two, { type: 'edit-item', targets, atM: middle(plan, '식당'), heightM: 0.9 });
    const [a, b] = targets.map((id) => next.items.find((i) => i.id === id)!);
    expect([b!.positionM[0] - a!.positionM[0], b!.positionM[1] - a!.positionM[1]]).toEqual([expect.closeTo(0.6, 3), expect.closeTo(0, 3)]);
    expect([a, b].map((i) => [i!.spaceId, i!.heightM])).toEqual([a, b].map(() => [named(plan, '식당').id, { basis: 'user', value: 0.9 }]));
    // One of them would stand outside, so none moves.
    expect(problem(two, { type: 'edit-item', targets: [...targets].reverse(), atM: [plan.spaces[0]!.outlineM[0]![0] - 50, 0] })).toBe('outside');
  });

  it('can be copied; the copy is no object of the drawing', () => {
    const next = edit(edit(plan, { type: 'edit-item', targets: [chair.id], name: { ko: '1호기' } }), { type: 'copy-item', target: chair.id, atM: room });
    const [copy] = made(next);
    expect(copy).toMatchObject({ definitionId: chair.definitionId, widthM: chair.widthM, spaceId: named(plan, '회의실-1').id });
    expect(copy).not.toHaveProperty('sourceRef');
    expect(copy).not.toHaveProperty('name');
  });
});

describe('lamps', () => {
  const lit = edit(plan, { type: 'add-item', model: 'led-panel', placesM: [room], rotationDeg: 0 });
  const [lamp] = made(lit);
  const now = (p: FloorPlan) => p.items.find((i) => i.id === lamp!.id)!;

  it('hang under the ceiling, and their light is an estimate until the user enters it', () => {
    expect(lamp).toMatchObject({ category: 'lighting', positionM: [...room, 2.65], light: { fluxLm: { basis: 'assumed', value: 4000 }, colourK: { basis: 'assumed', value: 4000 } } });
    expect(now(edit(lit, { type: 'edit-item', targets: [lamp!.id], fluxLm: 3200 })).light).toMatchObject({ fluxLm: { basis: 'user', value: 3200 }, colourK: { basis: 'assumed' } });
  });

  it('follow the ceiling when its height changes, when they are thicker and when they move', () => {
    expect(now(edit(lit, { type: 'describe', target: named(plan, '회의실-1').id, ceilingHeightM: 3 })).positionM[2]).toBe(2.95);
    expect(now(edit(lit, { type: 'edit-item', targets: [lamp!.id], heightM: 0.1 })).positionM[2]).toBe(2.6);
    expect(now(edit(lit, { type: 'edit-item', targets: [lamp!.id], atM: middle(plan, '생산홀') })).positionM[2]).toBe(6.45);
  });

  it('stay at a height the user gave them', () => {
    const low = edit(lit, { type: 'edit-item', targets: [lamp!.id], baseM: 2 });
    expect(now(edit(low, { type: 'describe', target: named(plan, '회의실-1').id, ceilingHeightM: 3 })).positionM[2]).toBe(2);
    const floor = edit(plan, { type: 'add-item', model: 'floor-lamp', placesM: [room], rotationDeg: 0 });
    expect(edit(floor, { type: 'edit-item', targets: [made(floor)[0]!.id], heightM: 1.4 }).items.at(-1)!.positionM[2]).toBe(0);
  });

  it('of a drawing hang under the ceiling until somebody says otherwise', () => {
    const { definitionId, id } = plan.items.find((i) => i.spaceId === named(plan, '식당').id)!;
    const drawn = edit(plan, { type: 'classify', definitionId, category: 'lighting' });
    const own = (p: FloorPlan) => p.items.find((i) => i.id === id)!;
    expect(mountM(own(drawn), named(plan, '식당'))).toBeCloseTo(2.7 - own(drawn).heightM.value, 6);
    expect(mountM(own(edit(drawn, { type: 'edit-item', targets: [id], baseM: 0 })), named(plan, '식당'))).toBeLessThan(0.01);
    // What is no lamp any more gives no light.
    const bright = edit(drawn, { type: 'edit-item', targets: [id], fluxLm: 900 });
    expect(own(edit(bright, { type: 'classify', definitionId, category: 'equipment' }))).not.toHaveProperty('light');
  });
});

describe('drawing without a drawing', () => {
  const blank = blankFindings().base;
  const first = edit(blank, { type: 'add-room', outlineM: [[0, 0], [4, 0], [4, 3], [0, 3]], thicknessM: 0.2 });
  const second = edit(first, { type: 'add-room', outlineM: [[4, 0], [7, 0], [7, 3], [4, 3]], thicknessM: 0.2 });

  it('a room has its walls on the outline and the floor between them', () => {
    expect(first.walls).toHaveLength(4);
    expect(first.spaces).toHaveLength(1);
    expect(spaceAreaM2(first.spaces[0]!)).toBeCloseTo(3.8 * 2.8, 6);
    expect(first.spaces[0]).toMatchObject({ id: 'L01-S001', status: 'edited', ceilingHeightM: { basis: 'assumed', value: 2.7 } });
    expect(first.walls[0]).toMatchObject({ thicknessM: { basis: 'user', value: 0.2 }, heightM: { basis: 'assumed' } });
  });

  it('the next room shares the wall between them', () => {
    expect(second.walls).toHaveLength(7);
    expect(second.spaces.map((s) => spaceAreaM2(s).toFixed(2))).toEqual(['10.64', '7.84']);
    const door = edit(second, { type: 'add-opening', kind: 'door', atM: [4, 1.5], widthM: 0.9 });
    expect(door.openings[0]!.joins.toSorted()).toEqual(second.spaces.map((s) => s.id).toSorted());
  });

  it('a room inside a room takes its floor from it', () => {
    const third = edit(first, { type: 'add-room', outlineM: [[0, 0], [1.5, 0], [1.5, 1.5], [0, 1.5]], thicknessM: 0.1 });
    expect(third.walls).toHaveLength(6);
    expect(third.spaces).toHaveLength(2);
    expect(third.spaces.map(spaceAreaM2).reduce((a, b) => a + b)).toBeLessThan(3.8 * 2.8);
    expect(Math.min(...third.spaces.map(spaceAreaM2))).toBeCloseTo(1.35 * 1.35, 6);
  });

  it('a wall on the far side of a thin one leaves the room behind it alone', () => {
    const thin = edit(blank, { type: 'add-room', outlineM: [[0, 0], [4, 0], [4, 3], [0, 3]], thicknessM: 0.1 });
    const next = edit(thin, { type: 'add-room', outlineM: [[4, 1], [7, 1], [7, 3], [4, 3]], thicknessM: 0.2 });
    // Its walls end at the face of the thin wall towards that room.
    expect(next.walls[4]!.axisM[0]).toEqual([3.95, 1]);
    expect(next.spaces[0]!.outlineM).toHaveLength(4);
    expect(spaceAreaM2(next.spaces[0]!)).toBeCloseTo(3.9 * 2.9, 6);
    const wall = edit(thin, { type: 'add-wall', lineM: [[4, 1.5], [7, 1.5]], thicknessM: 0.2 });
    expect(wall.spaces[0]!.outlineM).toEqual(thin.spaces[0]!.outlineM);
  });

  it('refuses what is no room and what is there already', () => {
    expect(problem(blank, { type: 'add-room', outlineM: [[0, 0], [4, 0], [4, 0.2], [0, 0.2]], thicknessM: 0.2 })).toBe('too-small');
    expect(problem(blank, { type: 'add-room', outlineM: [[0, 0], [4, 3], [4, 0], [0, 3]], thicknessM: 0.2 })).toBe('too-small');
    expect(problem(first, { type: 'add-room', outlineM: [[0, 0], [4, 0], [4, 3], [0, 3]], thicknessM: 0.2 })).toBe('nothing');
  });

  it('doors can open the other way, slide, and get their own height', () => {
    const door = edit(second, { type: 'add-opening', kind: 'door', atM: [4, 1.5], widthM: 0.9 });
    const [{ id }] = door.openings as [FloorPlan['openings'][number]];
    const turned = edit(door, { type: 'describe-opening', target: id, swing: { hinge: 'end', side: 'left' }, heightM: 2.3 });
    expect(turned.openings[0]).toMatchObject({ swing: { hinge: 'end', side: 'left' }, heightM: { basis: 'user', value: 2.3 } });
    expect(edit(turned, { type: 'describe-opening', target: id, swing: null }).openings[0]).not.toHaveProperty('swing');
    expect(problem(door, { type: 'describe-opening', target: id })).toBe('nothing');
    expect(problem(door, { type: 'describe-opening', target: 'D9' })).toBe('missing');
  });
});

describe('a session with such changes', () => {
  const chair = plan.items.find((i) => i.category === 'furniture')!;
  const commands: readonly EditCommand[] = [
    { type: 'finish', targets: [named(plan, '생산홀').id], finish: 'terrazzo' },
    { type: 'add-item', model: 'led-panel', placesM: [room, [room[0] + 1, room[1]]], rotationDeg: 0 },
    { type: 'edit-item', targets: [chair.id], atM: room, heightM: 1.1, name: { ko: '안내용 의자' } },
    { type: 'copy-item', target: chair.id, atM: [room[0] + 1, room[1]] },
  ];
  const session = commands.reduce((s, command) => change(s, command, at), openSession(findings));
  const now = currentPlan(session);

  it('comes back from its file as it was', () => {
    expect(currentPlan(readProject(writeProject(session)))).toEqual(now);
  });

  it('can be undone and redone step by step', () => {
    const back = commands.reduce((s) => undo(s), session);
    expect(currentPlan(back)).toEqual(plan);
    expect(currentPlan(commands.reduce((s) => redo(s), back))).toEqual(now);
  });

  it('goes on with a revised drawing in which the same things have other ids', () => {
    const renamed = { ...findings, base: { ...plan, items: plan.items.map((i, k) => ({ ...i, id: `I${String(k + 501).padStart(5, '0')}` })) } };
    const { session: next } = revise(session, renamed);
    expect(next.aside).toEqual([]);
    const after = currentPlan(next);
    expect(after.items.map((i) => i.id).toSorted()).toEqual(now.items.map((i) => i.id).toSorted());
    expect(after.items.find((i) => i.id === chair.id)).toMatchObject({ name: { ko: '안내용 의자' }, heightM: { value: 1.1 } });
    expect(named(after, '생산홀').floorFinish).toEqual({ basis: 'user', value: 'terrazzo' });
  });

  it('reads files of the version before', () => {
    const old = JSON.parse(writeProject(openSession(findings))) as { base: { schemaVersion: string } };
    old.base.schemaVersion = '0.4.0';
    expect(currentPlan(readProject(JSON.stringify(old))).spaces).toEqual(plan.spaces);
  });
});
