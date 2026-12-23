import { recognize } from '../../src/cad/recognize/recognize.ts';
import type { FloorPlan } from '../../src/core/schema/index.ts';
import { read } from './helpers.ts';
import { PROFILE_B, STYLE_B, factory } from './plan-builder.ts';
import type { Point } from '../../src/core/geometry.ts';

export const EXAMPLE_FILE = new URL('../../src/presets/example-plan.json', import.meta.url);

const ENGLISH: Readonly<Record<string, string>> = {
  생산홀: 'Production hall', 제어실: 'Control room', 검사실: 'Inspection', 포장실: 'Packing', 자재실: 'Materials', 전실: 'Lobby', 통로: 'Passage', 전시실: 'Showroom',
  '설계팀 · 구매팀': 'Design · Purchasing',
};

/** The plan the page opens with: an invented factory, drawn as DXF and read by the same recognition as real drawings. */
export const examplePlan = async (): Promise<FloorPlan> => {
  const { furniture, equipment } = STYLE_B.layers;
  const box = (w: number, d: number): (readonly [Point, Point])[] => [[[0, 0], [w, 0]], [[w, 0], [w, d]], [[w, d], [0, d]], [[0, d], [0, 0]]];
  const drawing = factory(STYLE_B)
    .window([4, 23.85], [10, 23.85]).window([14, 23.85], [20, 23.85]).window([27, 23.85], [31, 23.85]).window([33, 23.85], [38, 23.85])
    .window([39.85, 11], [39.85, 15]).window([39.85, 17.5], [39.85, 22.5]).window([39.85, 5], [39.85, 9])
    .blockOf('DESK', furniture, box(1.6, 0.8), [26, 28.2, 30.4, 34.4, 36.6].flatMap((x) => [{ at: [x, 17] as const }, { at: [x, 18.2] as const }, { at: [x, 21.4] as const }]))
    .blockOf('PRESS', equipment, box(3.2, 1.8), [2, 7, 17].flatMap((x) => [{ at: [x, 2] as const }, { at: [x, 5.6] as const }]))
    .blockOf('LINE', equipment, box(12, 1.2), [{ at: [8, 16.5] }, { at: [8, 19.5] }])
    .blockOf('BENCH', furniture, box(2, 0.7), [{ at: [26, 14.8] }, { at: [28.6, 14.8] }, { at: [33, 14.8] }, { at: [36, 14.8] }]);
  const { plan } = recognize(await read(drawing.build()), { profile: PROFILE_B, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: PROFILE_B.id } });
  return {
    ...plan,
    id: 'example-factory',
    level: { ...plan.level, name: { ko: '예시 공장 1층', en: 'Example factory, level 1' } },
    spaces: plan.spaces.map((s) => ({ ...s, name: { ...s.name, ...(ENGLISH[s.name.ko] ? { en: ENGLISH[s.name.ko] } : {}) } })),
  };
};
