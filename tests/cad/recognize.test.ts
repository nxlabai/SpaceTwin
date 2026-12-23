import { beforeAll, describe, expect, it } from 'vitest';
import { clean } from '../../src/cad/clean.ts';
import { flatten } from '../../src/cad/flatten.ts';
import { KR_GENERIC } from '../../src/cad/profile/kr-generic.ts';
import { loadProfile } from '../../src/cad/profile/load.ts';
import { profileSchema } from '../../src/cad/profile/profile.ts';
import type { Profile } from '../../src/cad/profile/profile.ts';
import { Source } from '../../src/cad/recognize/classify.ts';
import { recognize } from '../../src/cad/recognize/recognize.ts';
import type { Recognition } from '../../src/cad/recognize/recognize.ts';
import { spaceAreaM2 } from '../../src/core/schema/index.ts';
import type { Space } from '../../src/core/schema/index.ts';
import { BoxIndex, SegmentIndex, segment } from '../../src/cad/recognize/segments.ts';
import { EOF, HEADER, block, insert, line, read, section } from './helpers.ts';
import { FACTORY_AREAS, OFFICE_AREAS, PlanBuilder, STYLE_A, STYLE_B, factory, office } from './plan-builder.ts';
import type { Style } from './plan-builder.ts';

const PROFILE_A: Profile = { ...KR_GENERIC, labels: { ...KR_GENERIC.labels, number: '^[A-Z]\\d{1,3}$' } };
const PROFILE_B: Profile = {
  ...KR_GENERIC,
  id: 'office-b',
  layers: [
    { match: '^P-01', category: 'wall' }, { match: '^P-02', category: 'door' }, { match: '^P-03', category: 'window' }, { match: '^P-04', category: 'shutter' },
    { match: '^P-05', category: 'column' }, { match: '^T-NAME', category: 'room-tag' }, { match: '^F-09', category: 'equipment' }, { match: '^F-', category: 'furniture' },
  ],
  labels: { ...KR_GENERIC.labels, ceiling: '^H\\s*=\\s*([\\d.,]+)$' },
};
const run = async (plan: PlanBuilder, profile: Profile, build: Parameters<PlanBuilder['build']>[0] = {}): Promise<Recognition> =>
  recognize(await read(plan.build(build)), { profile, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: profile.id } });
const joins = (r: Recognition, kind?: string) => r.plan.openings.filter((o) => kind === undefined || o.kind === kind).map((o) => o.joins.map((id) => r.plan.spaces.find((s) => s.id === id)?.name.ko ?? id).sort().join(' | ')).sort();
const byName = (r: Recognition, name: string): Space => {
  const found = r.plan.spaces.find((s) => s.name.ko === name);
  if (!found) throw new Error(`no space ${name}`);
  return found;
};

describe('an office of six rooms and a corridor', () => {
  const variants: [string, Partial<Style>, Parameters<PlanBuilder['build']>[0]][] = [
    ['as drawn', {}, {}],
    ['turned by 17 degrees', { rotationDeg: 17 }, {}],
    ['with doors as mirrored blocks', { doorBlocks: true }, {}],
    ['with wall lines running through each other', {}, { trim: false }],
    ['with plasterboard lines inside the walls', { boardM: 0.0125 }, {}],
    ['with doors and windows drawn over unbroken walls', { uncut: true }, {}],
    ['with unbroken walls, turned by 17 degrees', { uncut: true, rotationDeg: 17, doorBlocks: true }, {}],
    ['with tags as blocks, some mirrored', { tagBlocks: true }, {}],
    ['with walls that stop 60 mm short', {}, { shortenM: 0.06 }],
    ['with short walls, turned by 31 degrees', { rotationDeg: 31 }, { shortenM: 0.06 }],
  ];
  it.each(variants)('%s', async (_, style, build) => {
    const r = await run(office({ ...STYLE_A, ...style }), PROFILE_A, build);
    expect(r.plan.spaces.map((s) => s.number).sort()).toEqual(Object.keys(OFFICE_AREAS).sort());
    for (const s of r.plan.spaces) expect(Math.abs(spaceAreaM2(s) / OFFICE_AREAS[s.number ?? '']! - 1), s.id).toBeLessThan(0.0005);
    expect(r.plan.spaces.map((s) => s.id).sort()[0]).toBe('L01-B1');
    expect(joins(r, 'door')).toEqual(['outdoor | 복도', '복도 | 사무실', '복도 | 자료실', '복도 | 작업장', '복도 | 창고', '복도 | 회의실', '복도 | 휴게실'].sort());
    expect(joins(r, 'window')).toEqual(['outdoor | 사무실', 'outdoor | 자료실', 'outdoor | 작업장', 'outdoor | 회의실']);
    expect(r.plan.columns).toHaveLength(1);
    expect(r.plan.walls).toHaveLength(10);
    const lengths = (list: readonly (readonly [readonly [number, number], readonly [number, number]])[]) => list.map(([a, b]) => Number(Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(3))).sort((a, b) => a - b);
    expect(lengths(r.plan.openings.map((o) => o.spanM))).toEqual([0.9, 0.9, 0.9, 0.9, 0.9, 1, 1.8, 2, 3, 4, 4]);
    // Each corner of the outer wall is filled by one of the two walls that meet there.
    const outer = lengths(r.plan.walls.filter((w) => w.thicknessM.value > 0.15).map((w) => w.axisM));
    expect(outer.reduce((a, b) => a + b, 0)).toBeGreaterThan(2 * 20 + 2 * 11.6 - 0.001);
    expect(outer.slice(2)).toEqual([20, 20]);
    expect(r.review).toEqual([]);
  });

  it('takes ceiling heights from the drawing and marks the rest as assumed', async () => {
    const r = await run(office(STYLE_A), PROFILE_A);
    expect(byName(r, '작업장').ceilingHeightM).toMatchObject({ basis: 'cad', value: 4.5 });
    expect(byName(r, '자료실').ceilingHeightM).toMatchObject({ basis: 'assumed', value: 2.7 });
    expect(byName(r, '자료실').floorFinish.basis).toBe('assumed');
    expect(r.plan.walls.every((w) => w.thicknessM.basis === 'cad')).toBe(true);
    expect([...new Set(r.plan.walls.map((w) => w.thicknessM.value))].sort()).toEqual([0.1, 0.2]);
  });

  it('describes doors, furniture and machines', async () => {
    const r = await run(office({ ...STYLE_A, rotationDeg: 17 }), PROFILE_A);
    const door = r.plan.openings.find((o) => o.kind === 'door' && o.joins.includes(byName(r, '회의실').id))!;
    expect(Math.hypot(door.spanM[1][0] - door.spanM[0][0], door.spanM[1][1] - door.spanM[0][1])).toBeCloseTo(0.9, 5);
    expect(door.swing).toEqual({ hinge: 'start', side: 'left' });
    const desks = r.plan.items.filter((i) => i.category === 'furniture');
    expect(new Set(desks.map((d) => d.definitionId)).size).toBe(1);
    expect(desks.map((d) => [d.spaceId, Number(d.widthM.toFixed(4)), Number(d.depthM.toFixed(4))])).toEqual(Array(3).fill(['L01-T2', 1.4, 0.7]));
    expect(desks.map((d) => d.mirrored)).toEqual([false, false, true]);
    const [machine] = r.plan.items.filter((i) => i.category === 'equipment');
    expect(machine).toMatchObject({ spaceId: 'L01-B3', heightM: { basis: 'assumed' } });
    expect([machine!.widthM, machine!.depthM, machine!.rotationDeg]).toEqual([expect.closeTo(2, 5), expect.closeTo(1, 5), expect.closeTo(17, 5)]);
  });

  it('compares with the outline the designer drew', async () => {
    const { boundaries } = await run(office(STYLE_A), PROFILE_A);
    expect(boundaries).toHaveLength(1);
    expect(boundaries[0]).toMatchObject({ spaceId: 'L01-B1' });
    expect(boundaries[0]!.f1).toBeGreaterThan(0.99);
  });

  it('gives the same plan again', async () => {
    const [a, b] = await Promise.all([run(office(STYLE_A), PROFILE_A), run(office(STYLE_A), PROFILE_A)]);
    expect(a).toEqual(b);
  });
});

describe('a factory in the style of another office, with a profile only', () => {
  let r: Recognition;
  beforeAll(async () => { r = await run(factory(STYLE_B), PROFILE_B); });

  it('finds every room with its area', () => {
    expect(r.plan.spaces.filter((s) => !s.name.ko.startsWith('공간')).map((s) => s.name.ko).sort()).toEqual(Object.keys(FACTORY_AREAS).sort());
    for (const [name, area] of Object.entries(FACTORY_AREAS)) expect(Math.abs(spaceAreaM2(byName(r, name)) / area - 1), name).toBeLessThan(0.005);
    expect(byName(r, '생산홀').holesM).toHaveLength(2);
    expect(byName(r, '생산홀').ceilingHeightM).toMatchObject({ basis: 'cad', value: 6.5 });
  });

  const variants: [string, Partial<Style>][] = [['turned by 23 degrees', { rotationDeg: 23 }], ['with unbroken walls', { uncut: true }], ['with face lines drawn twice', { boardM: 0 }], ['with doors as single lines', { doorBlocks: false }]];
  it.each(variants)('finds the same rooms and doors %s', async (_, style) => {
    const t = await run(factory({ ...STYLE_B, ...style }), PROFILE_B);
    for (const [name, area] of Object.entries(FACTORY_AREAS)) expect(Math.abs(spaceAreaM2(byName(t, name)) / area - 1), name).toBeLessThan(0.005);
    expect(joins(t, 'door')).toEqual(joins(r, 'door'));
  });

  it('keeps walls whole where other walls meet them', () => {
    expect(r.plan.walls).toHaveLength(16);
    expect(Math.max(...r.plan.walls.map((w) => Math.abs(w.axisM[1][0] - w.axisM[0][0])))).toBeCloseTo(40, 5);
  });

  it('knows doors that swing to both sides', () => {
    const door = r.plan.openings.find((o) => o.joins.includes(byName(r, '검사실').id) && o.joins.includes(byName(r, '통로').id))!;
    expect(door.swing).toEqual({ hinge: 'start', side: 'both' });
  });

  it('recognises shutters, sliding doors and doors from wall to wall', () => {
    expect(joins(r, 'shutter')).toEqual(['outdoor | 생산홀']);
    expect(r.plan.openings.find((o) => o.kind === 'shutter')?.heightM).toMatchObject({ basis: 'cad', value: 3.5 });
    expect(joins(r, 'door')).toEqual(expect.arrayContaining(['생산홀 | 설계팀 · 구매팀', '전실 | 통로']));
    const across = r.plan.openings.find((o) => o.joins.includes(byName(r, '전실').id) && o.joins.includes(byName(r, '통로').id))!;
    expect(across.swing).toMatchObject({ hinge: 'both' });
    expect(Math.abs(across.spanM[1][0] - across.spanM[0][0])).toBeCloseTo(1.9, 6);
  });

  it('divides rooms at an open passage, closes the hole in the outer wall, and reports both', () => {
    const between = r.plan.virtualBoundaries.map((v) => v.joins.map((id) => r.plan.spaces.find((s) => s.id === id)?.name.ko ?? id).sort().join(' | ')).sort();
    expect(between).toEqual(['outdoor | 자재실', '검사실 | 포장실']);
    expect(r.review.find((v) => v.code === 'divided')?.metres).toBeCloseTo(1.5, 2);
    const leak = r.review.find((v) => v.code === 'leak')!;
    expect(leak.metres).toBeCloseTo(1, 2);
    expect(leak.at[0] + r.plan.transform!.originM[0]).toBeCloseTo(27.5, 1);
  });

  it('leaves open-plan offices together and asks the user', () => {
    expect(r.review.filter((v) => v.code === 'shared-space').map((v) => v.text)).toEqual(['설계팀 · 구매팀']);
  });

  it('takes a small closed cell without a name or a door for a shaft, up to the size in the profile', async () => {
    // The corner behind the curved wall has 1.93 square metres.
    expect(r.review.filter((v) => v.code === 'unnamed-space')).toEqual([]);
    expect(r.counts.smallAreas).toBe(1);
    const strict = await run(factory(STYLE_B), { ...PROFILE_B, maxCavityM2: 1.5 });
    expect(strict.review.filter((v) => v.code === 'unnamed-space')).toHaveLength(1);
    expect(strict.counts.smallAreas).toBe(0);
  });
});

describe('things to check by hand', () => {
  const W = STYLE_A.layers.wall;
  /** Two rooms of 5 m by 4 m side by side. */
  const pair = () => new PlanBuilder({ ...STYLE_A, leaders: false }).wall(0, 0, 10.3, 0.1).wall(0, 4.1, 10.3, 4.2).wall(0, 0, 0.1, 4.2).wall(5.1, 0.1, 5.2, 4.1).wall(10.2, 0, 10.3, 4.2);
  const codes = (r: Recognition) => r.review.map((v) => v.code).sort();

  it('reports a number that is used twice and keeps both rooms', async () => {
    const r = await run(pair().room({ number: 'A1', name: '가', at: [2, 2] }).room({ number: 'A1', name: '나', at: [7, 2] }), PROFILE_A);
    expect(r.plan.spaces.map((s) => [s.id, s.number, s.name.ko])).toEqual([['L01-A1', 'A1', '가'], ['L01-S001', undefined, '나']]);
    expect(codes(r)).toEqual(['duplicate-number']);
    expect(r.review[0]).toMatchObject({ target: 'L01-S001', text: 'A1' });
  });

  it('reports rooms without a name, names without a room, and things outside', async () => {
    const r = await run(pair().room({ number: 'A1', name: '가', at: [2, 2] }).room({ number: 'A9', name: '마당', at: [20, 2] })
      .polyline([[14, 1], [15, 1], [15, 2], [14, 2]], STYLE_A.layers.equipment).door({ from: [13, 3], to: [13.9, 3], side: 1 }, false), PROFILE_A);
    expect(codes(r)).toEqual(['door-without-wall', 'item-without-space', 'tag-without-space', 'unnamed-space']);
    expect(r.review.find((v) => v.code === 'tag-without-space')).toMatchObject({ text: 'A9 마당' });
    expect(r.plan.items).toEqual([]);
  });

  it('reports a door between a room and itself', async () => {
    const r = await run(pair().room({ number: 'A1', name: '가', at: [1, 1] }).room({ number: 'A2', name: '나', at: [7, 2] })
      .wall(2, 2, 4, 2.1).door({ from: [2.5, 2.05], to: [3.4, 2.05], side: 1 }), PROFILE_A);
    expect(codes(r)).toEqual(['opening-without-two-spaces']);
    expect(r.plan.openings).toEqual([]);
  });

  it('does not close an opening that is wider than the limit', async () => {
    const plan = () => pair().gap([5.15, 0.7], [5.15, 3.5]).room({ number: 'A1', name: '가', at: [2, 2] }).room({ number: 'A2', name: '나', at: [7, 2] });
    const wide = await run(plan(), PROFILE_A);
    expect(codes(wide)).toEqual(['shared-space']);
    const r = await run(plan(), { ...PROFILE_A, limitsM: { ...PROFILE_A.limitsM, neck: 3 } });
    expect(codes(r)).toEqual(['divided']);
    expect(r.plan.spaces.map((s) => s.name.ko)).toEqual(['가', '나']);
    // Each room gets up to the thickness of the wall in the opening, 0.1 m by 2.8 m.
    expect(r.plan.spaces.reduce((sum, s) => sum + spaceAreaM2(s), 0)).toBeCloseTo(2 * 5 * 4 + 0.1 * 2.8, 2);
  });

  it('closes small gaps at the ends of a glass partition without making a boundary', async () => {
    const hall = () => new PlanBuilder(STYLE_A).wall(0, 0, 10.3, 0.1).wall(0, 4.1, 10.3, 4.2).wall(0, 0, 0.1, 4.2).wall(10.2, 0, 10.3, 4.2)
      .room({ number: 'A1', name: '가', at: [2, 2] }).room({ number: 'A2', name: '나', at: [7, 2] });
    const r = await run(hall().line([5, 0.18], [5, 4.02], STYLE_A.layers.window), PROFILE_A);
    expect(r.plan.spaces.map((s) => Number(spaceAreaM2(s).toFixed(2)))).toEqual([19.6, 20.8]);
    expect(r.plan.virtualBoundaries).toEqual([]);
    expect(r.counts.closedGaps - (await run(hall(), PROFILE_A)).counts.closedGaps).toBe(2);
    expect(r.review).toEqual([]);
  });

  it('makes one opening of a door with glass drawn over it', async () => {
    const r = await run(new PlanBuilder({ ...STYLE_A, uncut: true }).wall(0, 0, 10.3, 0.1).wall(0, 4.1, 10.3, 4.2).wall(0, 0, 0.1, 4.2).wall(5.1, 0.1, 5.2, 4.1).wall(10.2, 0, 10.3, 4.2)
      .door({ from: [5.15, 1], to: [5.15, 1.9], side: 1 }).window([5.15, 1.1], [5.15, 1.8])
      .room({ number: 'A1', name: '가', at: [2, 2] }).room({ number: 'A2', name: '나', at: [7, 2] }), PROFILE_A);
    expect(r.plan.openings.map((o) => o.kind)).toEqual(['door']);
  });

  it('gives walls drawn as one line an assumed thickness', async () => {
    const r = await run(new PlanBuilder(STYLE_A).polyline([[0, 0], [6, 0], [6, 4], [0, 4]], W).room({ number: 'A1', name: '가', at: [2, 2] }), PROFILE_A);
    expect(r.counts.singleLineWalls).toBe(4);
    expect(r.plan.walls.every((w) => w.thicknessM.basis === 'assumed')).toBe(true);
    expect(spaceAreaM2(r.plan.spaces[0]!)).toBeCloseTo(24, 6);
  });

  it('reads stated areas, English names and heights in millimetres', async () => {
    const plan = pair().text([2, 3], 'A1', 0.15, STYLE_A.layers.tag).text([2, 2.7], '시험실', 0.15, STYLE_A.layers.tag).text([2, 2.4], 'TEST ROOM', 0.15, STYLE_A.layers.tag)
      .text([2, 2.1], '2,700', 0.15, STYLE_A.layers.tag).text([2, 1.8], '19.8 ㎡', 0.15, STYLE_A.layers.tag).room({ number: 'A2', name: '나', at: [7, 2] });
    const r = await run(plan, PROFILE_A);
    expect(r.plan.spaces[0]).toMatchObject({ number: 'A1', name: { ko: '시험실', en: 'TEST ROOM' }, statedAreaM2: 19.8, ceilingHeightM: { basis: 'cad', value: 2.7 } });
    expect(r.review).toEqual([]);
  });
});

describe('doors that are not drawn as a leaf in a gap', () => {
  const { wall: W, door: D } = STYLE_A.layers;
  const A = { number: 'A1', name: '가', at: [2, 2] } as const;
  const B = { number: 'A2', name: '나', at: [7, 2] } as const;
  const shell = () => new PlanBuilder({ ...STYLE_A, leaders: false }).wall(0, 0, 10.3, 0.1).wall(0, 4.1, 10.3, 4.2).wall(0, 0, 0.1, 4.2).wall(10.2, 0, 10.3, 4.2);
  /** Two rooms with a wall between them that ends at both sides of a door from y = 1 to y = 2. */
  const halves = () => shell().wall(5.1, 0.1, 5.2, 1).wall(5.1, 2, 5.2, 4.1).room(A).room(B);

  it('takes a line from jamb to jamb for a door, also when a jamb is too short for a wall', async () => {
    const r = await run(shell().room(A).room(B).polyline([[5.1, 0.1], [5.1, 0.16], [5.2, 0.16], [5.2, 0.1]], W, false).polyline([[5.1, 4.1], [5.1, 1.16], [5.2, 1.16], [5.2, 4.1]], W, false)
      .line([5.14, 0.17], [5.14, 1.15], D).line([5.16, 0.17], [5.16, 1.15], D), PROFILE_A);
    expect(joins(r, 'door')).toEqual(['가 | 나']);
    expect(r.plan.virtualBoundaries).toEqual([]);
    expect(r.review).toEqual([]);
  });

  it('looks for the door behind the details of its frame', async () => {
    const r = await run(halves().line([5.11, 1.012], [5.19, 1.012], W).line([5.11, 1.988], [5.19, 1.988], W).line([5.15, 1.02], [5.15, 1.98], D), PROFILE_A);
    expect(joins(r, 'door')).toEqual(['가 | 나']);
    expect(r.review).toEqual([]);
  });

  it('counts a hinged door once when its frame is drawn beside it', async () => {
    const r = await run(halves().door({ from: [5.15, 1], to: [5.15, 2], side: 1 }, false).line([5.33, 1], [5.33, 2], D), PROFILE_A);
    expect(joins(r)).toEqual(['가 | 나']);
    expect(r.review).toEqual([]);
  });

  it('makes one opening of a door with a leaf for each direction', async () => {
    // The door stands between two short jambs, one of them on a shaft, so that no wall leads to it.
    const r = await run(shell().room(A).room(B).wall(4.6, 1.25, 5.7, 1.35).wall(4.6, 1.35, 4.7, 4.1).wall(5.6, 1.35, 5.7, 4.1)
      .polyline([[5.1, 0.1], [5.1, 0.16], [5.2, 0.16], [5.2, 0.1]], W, false).polyline([[5.1, 1.25], [5.1, 1.19], [5.2, 1.19], [5.2, 1.25]], W, false)
      .door({ from: [5.143, 0.17], to: [5.143, 1.18], side: 1 }, false).door({ from: [5.157, 0.17], to: [5.157, 1.18], side: -1 }, false), PROFILE_A);
    expect(joins(r)).toEqual(['가 | 나']);
    const [[x0], [x1]] = r.plan.openings[0]!.spanM;
    expect(Math.abs(x1 - x0)).toBeLessThan(0.001);
    expect(r.review).toEqual([]);
  });

  it('reports a leaf that slides along an unbroken wall, once for all of its lines', async () => {
    const r = await run(shell().wall(5.1, 0.1, 5.2, 4.1).room(A).room(B).line([5.38, 1], [5.38, 3], D).line([5.42, 1], [5.42, 3], D).line([5.4, 1], [5.4, 2], D), PROFILE_A);
    expect(r.plan.openings).toEqual([]);
    expect(r.review.map((v) => [v.code, v.metres])).toEqual([['door-without-wall', 2]]);
  });

  it('finds the rooms beside an opening past a lining in front of the wall', async () => {
    const r = await run(halves().door({ from: [5.15, 1], to: [5.15, 2], side: 1 }, false).line([5.4, 0.1], [5.4, 4.1], W), PROFILE_A);
    expect(joins(r)).toEqual(['가 | 나']);
    expect(r.review).toEqual([]);
  });

  it('divides a room at its door when the name stands close to a wall', async () => {
    for (const at of [[2, 2], [2, 3.75], [0.45, 0.8]] as const) {
      const r = await run(shell().wall(5.1, 0.1, 5.2, 4.1).gap([5.15, 1], [5.15, 2.2]).room({ ...A, at }).room(B), PROFILE_A);
      expect(r.plan.spaces.map((v) => v.name.ko), String(at)).toEqual(['가', '나']);
      expect(r.review.map((v) => v.code), String(at)).toEqual(['divided']);
      expect(r.review[0]?.metres).toBeCloseTo(1.2, 6);
    }
  });
});

describe('tags', () => {
  const { tag: T, wall: W } = STYLE_A.layers;

  it('keep to their own box and their own leader when they stand in a column', async () => {
    // Three rooms, their tags beside the building with gaps of 0.1 m, less than the text is high.
    const plan = new PlanBuilder(STYLE_A).wall(0, 0, 4.1, 0.1).wall(0, 9.1, 4.1, 9.2).wall(0, 0, 0.1, 9.2).wall(4, 0, 4.1, 9.2).wall(0.1, 3, 4, 3.1).wall(0.1, 6, 4, 6.1);
    ([['A1', '가', 1.5], ['A2', '나', 4.5], ['A3', '다', 7.5]] as const).forEach(([number, name, y], i) => {
      const [low, turn] = [4 + i * 0.7, 6 + i * 0.3];
      plan.polyline([[8, low], [10, low], [10, low + 0.6], [8, low + 0.6]], T).line([8, low + 0.3], [10, low + 0.3], T)
        .text([8.1, low + 0.35], number, 0.15, T).text([8.1, low + 0.05], name, 0.15, T)
        .line([8, low + 0.3], [turn, low + 0.3], T).line([turn, low + 0.3], [turn, y], T).line([turn, y], [2, y], T);
    });
    const r = await run(plan, PROFILE_A);
    const lowest = (s: Space) => Math.min(...s.outlineM.map((q) => q[1])) + (r.plan.transform?.originM[1] ?? 0) - STYLE_A.originM[1];
    expect(r.plan.spaces.map((s) => [s.number, s.name.ko, Math.round(lowest(s))])).toEqual([['A3', '다', 6], ['A2', '나', 3], ['A1', '가', 0]]);
    expect(r.review).toEqual([]);
  });

  it('give the number of the room to a space that also holds labels without a number', async () => {
    const r = await run(new PlanBuilder({ ...STYLE_A, leaders: false }).wall(0, 0, 10.3, 0.1).wall(0, 4.1, 10.3, 4.2).wall(0, 0, 0.1, 4.2).wall(10.2, 0, 10.3, 4.2)
      .room({ number: 'A1', name: '가', ceilingM: 3.1, at: [2, 2] }).text([8, 2], 'LIFT', 0.15, T), PROFILE_A);
    expect(r.plan.spaces).toHaveLength(1);
    expect(r.plan.spaces[0]).toMatchObject({ id: 'L01-A1', number: 'A1', name: { ko: '가' }, ceilingHeightM: { basis: 'cad', value: 3.1 } });
    expect(r.review.map((v) => [v.code, v.text])).toEqual([['shared-space', '가 · LIFT']]);
  });

  it('are not divided by the walls of a referenced drawing that the profile leaves out', async () => {
    const other = ['X-SITE', '0', W].join('$');
    const plan = () => new PlanBuilder({ ...STYLE_A, leaders: false }).wall(0, 0, 4.1, 0.1).wall(0, 4.1, 4.1, 4.2).wall(0, 0, 0.1, 4.2).wall(4, 0, 4.1, 4.2).room({ number: 'A1', name: '가', at: [1, 1] })
      .line([0.1, 2.5], [4, 2.5], other).line([0.1, 2.6], [4, 2.6], other);
    expect((await run(plan(), PROFILE_A)).plan.spaces).toHaveLength(2);
    const r = await run(plan(), { ...PROFILE_A, layers: [{ reference: '^X-SITE', match: '.', category: 'ignore' }, ...PROFILE_A.layers] });
    expect(r.plan.spaces.map((s) => s.name.ko)).toEqual(['가']);
  });
});

describe('outlines for areas', () => {
  const { boundary: L, tag: T } = STYLE_A.layers;
  const room = () => new PlanBuilder({ ...STYLE_A, leaders: false }).wall(0, 0, 5.2, 0.1).wall(0, 4.1, 5.2, 4.2).wall(0, 0, 0.1, 4.2).wall(5.1, 0, 5.2, 4.2).room({ number: 'A1', name: '가', at: [1, 3] })
    .polyline([[0.1, 0.1], [5.1, 0.1], [5.1, 4.1], [0.1, 4.1]], L).polyline([[0.1, 0.1], [2.1, 0.1], [2.1, 2.1], [0.1, 2.1]], L);
  const areas = (r: Recognition) => r.boundaries.map((b) => Math.round(b.areaM2)).sort((a, b) => a - b);

  it('all count when no areas are written', async () => {
    expect(areas(await run(room(), PROFILE_A))).toEqual([4, 20]);
  });

  it('count only with a written area when there are any, also when the outline is not closed', async () => {
    const r = await run(room().polyline([[10, 0], [13, 0], [13, 2], [10, 2]], L, false)
      .text([2, 2], '면적(㎡) : 20.00', 0.15, T).text([11, 1], '면적(㎡) : 6.00', 0.15, T).text([30, 1], '면적(㎡) : 77.00', 0.15, T), PROFILE_A);
    expect(areas(r)).toEqual([6, 20]);
  });
});

describe('search indexes', () => {
  it('finds boxes anywhere inside them', () => {
    const index = new BoxIndex([[0, 0, 10, 10], [1, 8, 2, 9.5]]);
    expect(index.at([1.5, 9])).toEqual([0, 1]);
    expect(index.at([9, 1])).toEqual([0]);
    expect(index.at([10.5, 1])).toEqual([]);
  });

  it('finds the nearest line at any distance within reach', () => {
    const index = new SegmentIndex([segment([0, 0], [100, 80]), segment([0, 5], [0, 90])]);
    expect(index.nearest([50, 41], 2)?.at[0]).toBeCloseTo(50.49, 2);
    expect(index.nearest([3, 70], 2)).toBeNull();
    expect(index.nearest([3, 70], 4)).toMatchObject({ at: [0, 70], distance: 3 });
  });
});

describe('profiles', () => {
  it('adds the rules of a file to the built-in profile', () => {
    const p = loadProfile({ id: 'mine', layers: [{ match: '^X$', category: 'wall' }], limitsM: { neck: 1.5 }, assumed: { ceilingHeightM: 3 } });
    expect(p.layers).toEqual([{ match: '^X$', category: 'wall' }, ...KR_GENERIC.layers]);
    expect(p.limitsM).toEqual({ ...KR_GENERIC.limitsM, neck: 1.5 });
    expect(p.assumed).toEqual({ ...KR_GENERIC.assumed, ceilingHeightM: 3 });
    expect(p.minSpaceM2).toBe(KR_GENERIC.minSpaceM2);
    expect(p.maxCavityM2).toBe(KR_GENERIC.maxCavityM2);
    const own = loadProfile({ id: 'mine', maxCavityM2: 1.5, layers: [{ reference: '^X-', match: '.', category: 'ignore' }] });
    expect(own.maxCavityM2).toBe(1.5);
    expect(own.layers[0]).toEqual({ reference: '^X-', match: '.', category: 'ignore' });
    expect(() => loadProfile({ id: 'mine', limits: {} })).toThrow();
  });

  it('accepts the built-in profile and rejects broken patterns', () => {
    expect(profileSchema.parse(KR_GENERIC)).toEqual(KR_GENERIC);
    expect(profileSchema.safeParse({ ...KR_GENERIC, layers: [{ match: '(', category: 'wall' }] }).success).toBe(false);
  });

  it('lets a decision about a block win over its layer', async () => {
    const before = await run(office(STYLE_A), PROFILE_A);
    const [desk] = before.plan.items.filter((i) => i.category === 'furniture');
    const after = await run(office(STYLE_A), { ...PROFILE_A, blocks: [{ definition: desk!.definitionId, category: 'equipment' }] });
    expect(after.plan.items.map((i) => i.category)).toEqual(Array(4).fill('equipment'));
  });

  it('applies a decision about a block to the blocks inside it', async () => {
    const text = HEADER + section('BLOCKS', ...block('INNER', ...line('A', 0, 0, 1000, 0, 'I-FUR')), ...block('OUTER', ...insert('B', 'INNER', 0, 0))) + section('ENTITIES', ...insert('C', 'OUTER', 0, 0)) + EOF;
    const drawing = await read(text);
    const flat = flatten(drawing);
    const of = (blocks: Profile['blocks']) => new Source(drawing, flat, clean(flat, 0.01), { ...KR_GENERIC, blocks }).shapes;
    const { definition } = new Source(drawing, flat, clean(flat, 0.01), KR_GENERIC);
    expect(of([])).toEqual(['furniture']);
    expect(of([{ definition: definition(0), category: 'wall' }, { definition: definition(1), category: 'column' }])).toEqual(['wall']);
    expect(of([{ definition: definition(1), category: 'column' }])).toEqual(['column']);
  });

  it('returns an empty plan when no layer is a wall', async () => {
    const r = await run(office(STYLE_A), { ...PROFILE_A, layers: [] });
    expect(r.plan.spaces).toEqual([]);
    expect(r.counts.shapesWithoutCategory).toBeGreaterThan(50);
  });
});
