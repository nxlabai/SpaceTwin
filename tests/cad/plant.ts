import type { Point } from '../../src/core/geometry.ts';
import { PlanBuilder } from './plan-builder.ts';
import type { Style } from './plan-builder.ts';

/** Invented factory with an office wing, furnished with blocks as drawings have them: 54 m by 33 m. */

type Line = readonly [Point, Point];
const ring = (points: readonly Point[]): Line[] => points.map((p, i): Line => [p, points[(i + 1) % points.length] ?? p]);
/** Corner, width and depth. */
const box = (x: number, y: number, w: number, d: number): Line[] => ring([[x, y], [x + w, y], [x + w, y + d], [x, y + d]]);
const oval = (x: number, y: number, rx: number, ry = rx, n = 24): Line[] => ring(Array.from({ length: n }, (_, i): Point => [x + rx * Math.cos((i * 2 * Math.PI) / n), y + ry * Math.sin((i * 2 * Math.PI) / n)]));
const turned = (lines: readonly Line[], degrees: number, [dx, dy]: Point): Line[] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const to = ([x, y]: Point): Point => [x * c - y * s + dx, x * s + y * c + dy];
  return lines.map(([a, b]): Line => [to(a), to(b)]);
};

/** Chair around its middle, looking up: the back is below. */
const CHAIR = [...box(-0.25, -0.2, 0.5, 0.46), ...box(-0.25, -0.28, 0.5, 0.08)];
const chairAt = (x: number, y: number, degrees: number) => turned(CHAIR, degrees, [x, y]);
const DESK = [...box(0, 0, 1.6, 0.8), ...box(0.5, 0.55, 0.6, 0.1), ...box(0.45, 0.2, 0.45, 0.16), ...chairAt(0.8, -0.38, 0)];
const meeting = (seats: number): Line[] => {
  const width = seats * 0.75 + 0.2;
  return [...box(0, 0, width, 1.2), ...Array.from({ length: seats }, (_, i) => 0.475 + i * 0.75).flatMap((x) => [...chairAt(x, -0.36, 0), ...chairAt(x, 1.56, 180)])];
};
const DINING = [...box(0, 0, 1.4, 0.8), ...[0.38, 1.02].flatMap((x) => [...chairAt(x, -0.36, 0), ...chairAt(x, 1.16, 180)])];
const CAFE = [...oval(0, 0, 0.4), ...[90, 210, 330].flatMap((a) => oval(0.72 * Math.cos((a * Math.PI) / 180), 0.72 * Math.sin((a * Math.PI) / 180), 0.22, 0.22, 16))];
const SOFA = [...box(0, 0, 2.2, 0.2), ...box(0, 0.2, 0.2, 0.65), ...box(2, 0.2, 0.2, 0.65), ...[0.2, 0.8, 1.4].flatMap((x) => box(x, 0.2, 0.6, 0.65))];
const PLANT = ring(Array.from({ length: 32 }, (_, i): Point => {
  const [t, r] = [(i * Math.PI) / 16, i % 2 === 0 ? 0.55 : 0.24];
  return [r * Math.cos(t), r * Math.sin(t)];
}));
const LOCKERS = [0, 0.3, 0.6].flatMap((x) => box(x, 0, 0.3, 0.5));
const SHELF = [...box(0, 0, 0.9, 0.38), ...box(0.03, 0.03, 0.84, 0.32)];
const STALL = [...box(0, 0, 0.03, 1.5), ...box(0.32, 0.02, 0.4, 0.2), ...oval(0.52, 0.46, 0.19, 0.24)];
const URINAL = [...box(0, 0, 0.38, 0.12), ...oval(0.19, 0.24, 0.17, 0.14)];
const BASINS = [...box(0, 0, 2.4, 0.55), ...[0.4, 1.2, 2].flatMap((x) => oval(x, 0.28, 0.21, 0.17))];
const RECEPTION = [...ring([[0, 0], [4, 0], [4, 1.6], [3.4, 1.6], [3.4, 0.6], [0, 0.6]]), ...chairAt(1.2, 1, 180), ...chairAt(2.4, 1, 180)];
const KITCHEN = [...box(0, 0, 3.6, 0.6), ...box(0.3, 0.1, 0.7, 0.4), ...box(1.5, 0.08, 0.6, 0.44), ...box(2.9, 0.02, 0.65, 0.56)];
const MILL = [
  ...ring([[0, 0.3], [2.6, 0.3], [2.6, 0], [3.4, 0], [3.4, 0.3], [3.6, 0.3], [3.6, 2.3], [2.7, 2.3], [2.7, 2.7], [0.6, 2.7], [0.6, 2.3], [0, 2.3]]),
  ...box(0.5, 0.45, 1.9, 0.9), ...box(0.7, 1.5, 1.5, 0.65), ...box(2.75, 0.5, 0.7, 1.6), ...box(2.7, 0.08, 0.6, 0.16), ...oval(1.45, 0.9, 0.3),
];
const PRESS = [...box(0, 0, 2.4, 2), ...box(0.3, 0.35, 1.8, 1.3), ...box(0.75, 0.7, 0.9, 0.6), ...box(2.4, 0.6, 0.35, 0.5)];
const LINE = [...box(0, 0, 14, 1.1), [[0, 0.15], [14, 0.15]] as Line, [[0, 0.95], [14, 0.95]] as Line, ...[2, 5.5, 9, 12].flatMap((x) => box(x, 0.2, 1.1, 0.7))];
const ROBOT = [...oval(0, 0, 0.55), ...oval(0, 0, 0.28), ...ring([[0.2, 0.16], [1.3, 0.34], [1.34, 0.1], [0.28, -0.1]]), ...box(1.32, 0.06, 0.3, 0.3)];
const RACK = [...box(0, 0, 2.8, 1.1), ...[0.08, 1, 1.92].flatMap((x) => box(x, 0.08, 0.8, 0.94))];
const AIR_HANDLER = [...box(0, 0, 4, 1.6), ...[0.06, 1.06, 2.36, 3.26].flatMap((x, i) => box(x, 0.06, [0.94, 1.24, 0.84, 0.68][i] ?? 0.5, 1.48)), ...oval(2.78, 0.8, 0.34)];
const PUMP = [...box(-0.6, -0.3, 1.2, 0.6), ...oval(-0.28, 0, 0.22), ...box(0.05, -0.17, 0.45, 0.34)];
const SWITCHGEAR = Array.from({ length: 5 }, (_, i) => box(i * 0.8, 0, 0.8, 0.9)).flat();
const PLINTH = [...box(0, 0, 1.6, 1.6), ...box(0.3, 0.3, 1, 1)];

/** Net floor areas by room name, computed by hand from the faces of the walls. */
export const PLANT_AREAS: Readonly<Record<string, number>> = {
  생산홀: 29.55 * 20.55 - 5.95 * 4.8 - 5 * 0.5 * 0.5, 제어실: 5.85 * 4.7, 자재창고: 11.7 * 11.7, 검사실: 5.85 * 11.7, 기계실: 5.85 * 11.7, 전기실: 5.7 * 5.7, 탈의실: 5.7 * 5.85,
  로비: 14.9 * 8.7, 전시실: 8.7 * 8.7 - (9 - (Math.PI * 9) / 4), '복도-1': 2.4 * 23.6, '복도-2': 21.2 * 2.2, 계단실: 3.5 * 4.9, 승강기: 2.9 * 4.9,
  '화장실(남)': 6.4 * 4.9, '화장실(여)': 6.6 * 4.9, '회의실-1': 7 * 6.6, '회의실-2': 4.9 * 6.6, 식당: 9.1 * 6.6, '영업팀 · 설계팀': 14.5 * 9.6, 임원실: 6.6 * 4.4, 탕비실: 6.6 * 5.1,
};
/** Shaft without a name. */
export const PLANT_SHAFT_M2 = 1.4 * 4.9;

export const plant = (style: Style): PlanBuilder => {
  const { layers: { furniture, equipment, column, door, wall } } = style;
  const fixture = 'F-05 SAN';
  const repeat = (n: number, at: (i: number) => Point, turn = 0, mirror = false) => Array.from({ length: n }, (_, i) => ({ at: at(i), turn, mirror }));
  const columns: readonly Point[] = [[6, 26], [13, 26], [20, 26], [6, 17.6], [13, 17.6]];
  const b = new PlanBuilder(style)
    // Outer walls, then the hall, the rooms below it and the office wing.
    .wall(0, 0, 54, 0.3).wall(0, 32.7, 54, 33).wall(0, 0, 0.3, 33).wall(53.7, 0, 54, 33)
    .wall(29.85, 0.3, 30, 32.7).wall(0.3, 12, 29.85, 12.15)
    .wall(12, 0.3, 12.15, 12).wall(18, 0.3, 18.15, 12).wall(24, 0.3, 24.15, 12).wall(24.15, 6, 29.85, 6.15)
    .wall(23.9, 27.9, 24, 32.7).wall(23.9, 27.9, 29.85, 28)
    .wall(30, 9, 53.7, 9.1).wall(32.4, 9, 32.5, 14.3).wall(32.4, 16.3, 32.5, 32.7).wall(32.4, 14, 53.7, 14.1).wall(32.4, 16.3, 53.7, 16.4)
    .wall(36, 9.1, 36.1, 14).wall(39, 9.1, 39.1, 14).wall(40.5, 9.1, 40.6, 14).wall(47, 9.1, 47.1, 14)
    .wall(39.5, 16.4, 39.6, 23).wall(44.5, 16.4, 44.6, 23).wall(32.5, 23, 53.7, 23.1)
    .wall(47, 23.1, 47.1, 32.7).wall(47.1, 27.5, 53.7, 27.6).wall(44.9, 0.3, 45, 9)
    .arc([50.7, 3.3], 3, 270, 360, wall)
    // A roller door, and a hole in the outer wall that somebody forgot to close.
    .gap([0.15, 14], [0.15, 18]).line([0.15, 14], [0.15, 18], 'P-04 SHUT').gap([5, 0.15], [6, 0.15])
    .gap([0.15, 3], [0.15, 6.5]).line([0.15, 3], [0.15, 6.5], 'P-04 SHUT')
    // Doors of the hall and the rooms around it.
    .gap([29.925, 19], [29.925, 21]).line([29.9, 19], [29.9, 20.05], door).line([29.95, 19.95], [29.95, 21], door)
    .gap([5, 12.075], [8, 12.075]).line([5, 12.075], [8, 12.075], 'P-04 SHUT')
    .door({ from: [14.5, 12.075], to: [15.5, 12.075], side: -1 }).door({ from: [20.5, 12.075], to: [21.5, 12.075], side: -1 }).door({ from: [27, 12.075], to: [28, 12.075], side: -1 })
    .door({ from: [26.4, 6.075], to: [27.4, 6.075], side: -1 }).door({ from: [25, 27.95], to: [26, 27.95], side: 1 })
    // Doors of the office wing.
    .door({ from: [34, 14.05], to: [35, 14.05], side: -1 }).door({ from: [37, 14.05], to: [38, 14.05], side: 1 })
    .door({ from: [45.7, 14.05], to: [46.6, 14.05], side: -1 }).door({ from: [47.4, 14.05], to: [48.3, 14.05], side: -1 })
    .door({ from: [33, 16.35], to: [34, 16.35], side: 1 }).door({ from: [40, 16.35], to: [41, 16.35], side: 1 }).swingDoor([45.4, 16.35], [46.5, 16.35])
    .door({ from: [32.45, 24], to: [32.45, 25], side: -1 }).door({ from: [47.05, 26.2], to: [47.05, 27.1], side: -1 }).door({ from: [47.05, 28], to: [47.05, 28.9], side: -1 })
    .door({ from: [44.95, 7], to: [44.95, 8], side: -1 })
    .opening([36, 0.15], [38, 0.15]).door({ from: [36, 0.15], to: [37, 0.15], side: 1 }, false).door({ from: [38, 0.15], to: [37, 0.15], side: -1 }, false)
    .opening([30.4, 9.05], [32, 9.05]).door({ from: [30.4, 9.05], to: [31.2, 9.05], side: 1 }, false).door({ from: [32, 9.05], to: [31.2, 9.05], side: -1 }, false)
    // Windows.
    .window([30.6, 0.15], [35.4, 0.15]).window([38.6, 0.15], [44.4, 0.15]).window([45.6, 0.15], [50, 0.15]).window([53.85, 4], [53.85, 8.4])
    .window([33.5, 32.85], [39, 32.85]).window([40, 32.85], [46, 32.85]).window([48, 32.85], [53, 32.85]).window([53.85, 17], [53.85, 22.4]).window([53.85, 23.8], [53.85, 27]).window([53.85, 28.2], [53.85, 32])
    .window([3, 32.85], [9, 32.85]).window([11, 32.85], [17, 32.85]).window([13, 0.15], [17, 0.15])
    // Hall.
    .blockOf('MILL', equipment, MILL, [...repeat(4, (i) => [2 + i * 5.2, 29], 0), ...repeat(1, () => [2, 21.2])])
    .blockOf('LINE', equipment, LINE, [{ at: [7.5, 23.6] }, { at: [7.5, 20.2] }])
    .blockOf('ROBOT', equipment, ROBOT, [{ at: [9.8, 22.3], turn: 60 }, { at: [14.4, 22.3], turn: 100 }, { at: [18.6, 22.3], turn: -80 }])
    .blockOf('PRESS', equipment, PRESS, repeat(4, (i) => [8 + i * 4.3, 13.8]))
    .blockOf('CONSOLE', furniture, DESK, [{ at: [28.6, 29.4], turn: 90 }, { at: [28.6, 31], turn: 90 }])
    // Store, inspection, plant rooms and changing room.
    .blockOf('RACK', equipment, RACK, [...repeat(3, (i) => [2.6 + i * 2.85, 10.6]), ...repeat(3, (i) => [2.6 + i * 2.85, 7.2]), ...repeat(3, (i) => [2.6 + i * 2.85, 6.05]), ...repeat(3, (i) => [2.6 + i * 2.85, 2])])
    .blockOf('BENCH', furniture, DESK, [...repeat(3, (i) => [13 + (i % 2) * 2.2, 2.2 + Math.floor(i / 2) * 2.6]), { at: [15.2, 4.8] }, { at: [13, 7.4] }, { at: [15.2, 7.4] }])
    .blockOf('AIR', equipment, AIR_HANDLER, [{ at: [19, 1.4] }, { at: [19, 4.4] }]).blockOf('PUMP', equipment, PUMP, repeat(3, (i) => [19.4 + i * 1.7, 8.4], 90))
    .blockOf('POWER', equipment, SWITCHGEAR, [{ at: [25, 0.6] }, { at: [25, 3.6] }])
    .blockOf('LOCKERS', furniture, LOCKERS, [...repeat(5, (i) => [24.6 + i * 0.9, 6.2]), ...repeat(4, (i) => [24.6 + i * 0.9, 8.6]), ...repeat(4, (i) => [28.2 - i * 0.9, 9.6], 180)])
    // Lobby and showroom.
    .blockOf('RECEPTION', furniture, RECEPTION, [{ at: [39.6, 6.2] }]).blockOf('SOFA', furniture, SOFA, [{ at: [32, 1.6] }, { at: [34.2, 4.6], turn: 180 }, { at: [40.2, 1.4] }])
    .blockOf('CAFE', furniture, CAFE, [{ at: [33.1, 3.1] }, { at: [47.2, 18] }, { at: [50, 31], turn: 20 }])
    .blockOf('PLANT', furniture, PLANT, [[31, 7.9], [31, 1.2], [44, 1.2], [44.1, 4.6], [35.9, 1.3], [53, 16.9], [53, 22.4], [33.2, 32], [46.4, 32], [33.2, 22.4], [53.1, 23.7]].map(([x, y]) => ({ at: [x ?? 0, y ?? 0] as const })))
    .blockOf('PLINTH', furniture, PLINTH, [{ at: [46.4, 5.4] }, { at: [49, 5.4] }, { at: [46.4, 1.8] }, { at: [51.6, 5.8] }])
    // Toilets.
    .blockOf('STALL', fixture, STALL, [...repeat(3, (i) => [40.7 + i * 0.95, 9.15]), ...repeat(5, (i) => [47.2 + i * 0.95, 9.15])])
    .blockOf('URINAL', fixture, URINAL, repeat(3, (i) => [44.1 + i * 0.8, 9.15])).blockOf('BASINS', fixture, BASINS, [{ at: [43.6, 13.95], turn: 180 }, { at: [51.6, 13.95], turn: 180 }])
    // Meeting, dining, offices.
    .blockOf('MEET-5', furniture, meeting(5), [{ at: [34.2, 19.1] }]).blockOf('MEET-3', furniture, meeting(3), [{ at: [43, 18.4], turn: 90 }])
    .blockOf('DINING', furniture, DINING, [46, 48.4, 50.8].flatMap((x) => [{ at: [x, 20.8] as const }, ...(x > 46 ? [{ at: [x, 18] as const }] : [])]))
    .blockOf('DESK', furniture, DESK, [[34, 24.9], [34, 28.3], [38.8, 24.9], [38.8, 28.3], [43.4, 28.3]].flatMap(([x = 0, y = 0]) => [...repeat(2, (i) => [x + i * 1.6, y]), ...repeat(2, (i) => [x + 1.6 + i * 1.6, y + 1.6], 180)]).concat([{ at: [49.6, 24.9], turn: 0, mirror: false }]))
    .blockOf('SHELF', furniture, SHELF, [...repeat(6, (i) => [42.2 + i * 0.9 - 0.6, 23.12]), ...repeat(3, (i) => [47.5 + i * 0.9, 23.12]), ...repeat(4, (i) => [35 + i * 0.9, 16.42])])
    .blockOf('KITCHEN', fixture, KITCHEN, [{ at: [48.2, 27.62] }])
    // Names. Two teams share one office, and the shaft beside the lift has none.
    .room({ number: '', name: '생산홀', ceilingM: 6.5, at: [26, 17] }).room({ number: '', name: '제어실', ceilingM: 2.6, at: [26, 30] })
    .room({ number: '', name: '자재창고', ceilingM: 6, at: [7, 4.6] }).room({ number: '', name: '검사실', ceilingM: 3, at: [15, 10.4] }).room({ number: '', name: '기계실', at: [20.6, 10.5] })
    .room({ number: '', name: '전기실', at: [27, 2.6] }).room({ number: '', name: '탈의실', ceilingM: 2.4, at: [27, 7.8] })
    .room({ number: '', name: '로비', ceilingM: 4.5, at: [38, 4] }).room({ number: '', name: '전시실', ceilingM: 4.5, at: [49, 4.2] })
    .room({ number: '', name: '복도-1', ceilingM: 2.6, at: [31.2, 24] }).room({ number: '', name: '복도-2', ceilingM: 2.6, at: [43, 15.2] })
    .room({ number: '', name: '계단실', at: [34.2, 11.5] }).room({ number: '', name: '승강기', at: [37.5, 11.5] })
    .room({ number: '', name: '화장실(남)', ceilingM: 2.4, at: [43.6, 12] }).room({ number: '', name: '화장실(여)', ceilingM: 2.4, at: [50.2, 12] })
    .room({ number: '', name: '회의실-1', ceilingM: 2.7, at: [36, 21.8] }).room({ number: '', name: '회의실-2', ceilingM: 2.7, at: [41, 22] }).room({ number: '', name: '식당', ceilingM: 2.7, at: [49, 19.9] })
    .room({ number: '', name: '영업팀', ceilingM: 2.7, at: [36, 31.4] }).room({ number: '', name: '설계팀', ceilingM: 2.7, at: [44, 26.4] })
    .room({ number: '', name: '임원실', ceilingM: 2.7, at: [51.6, 26.4] }).room({ number: '', name: '탕비실', at: [51, 29.4] })
    .text([0.6, 16], '4000x4000', 0.15, 'T-SIZE');
  for (const [x, y] of columns) b.polyline([[x, y], [x + 0.5, y], [x + 0.5, y + 0.5], [x, y + 0.5]], column);
  return b;
};
