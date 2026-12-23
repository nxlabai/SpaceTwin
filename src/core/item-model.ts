import { catalogueItem } from './catalogue.ts';
import { contains, perimeterM, polygonAreaM2 } from './geometry.ts';
import type { Point } from './geometry.ts';
import type { FloorPlan, ItemShape, Space } from './schema/index.ts';

type Item = FloorPlan['items'][number];
export type ItemKind =
  | 'seat' | 'sofa' | 'table' | 'cabinet' | 'panel' | 'display' | 'plant' | 'toilet' | 'counter' | 'machine' | 'conveyor' | 'lamp'
  /** Only for things from the catalogue: a drawing does not tell them from others. */
  | 'bed' | 'television' | 'kitchen' | 'bath' | 'shower' | 'rack' | 'floor-lamp';

/** What a part is made of. A `seam` lies a little lower and darker between the parts above it. */
export type Surface =
  | 'seat' | 'seat-seam' | 'sofa' | 'sofa-seam' | 'wood' | 'wood-seam' | 'leg' | 'device' | 'cabinet' | 'cabinet-seam' | 'pot' | 'leaf' | 'leaf-light'
  | 'ceramic' | 'ceramic-seam' | 'bowl' | 'metal' | 'metal-mid' | 'metal-dark' | 'belt' | 'carton' | 'linen' | 'blanket' | 'glow';
/** Upright part of an item between two heights. */
export interface Solid {
  readonly surface: Surface;
  readonly outline: readonly Point[];
  readonly fromM: number;
  readonly toM: number;
}
export interface ItemModel {
  /** Kind of the largest body. */
  readonly kind: ItemKind;
  readonly heightM: number;
  /** Around the middle of the item, x along its width, in the size of the shape. */
  readonly solids: readonly Solid[];
}

/** Usual heights. No plan drawing holds them, so whatever uses them has to be marked as an estimate. */
const HEIGHT_M: Readonly<Record<ItemKind, number>> = {
  seat: 0.8, sofa: 0.75, table: 0.73, cabinet: 1.2, panel: 1.8, display: 0.9, plant: 1.1, toilet: 0.75, counter: 0.85, machine: 2, conveyor: 0.95, lamp: 0.1,
  bed: 0.95, television: 1.25, kitchen: 0.86, bath: 0.56, shower: 2, rack: 2, 'floor-lamp': 1.6,
};
const SEAM_M = 0.015;
/** Cabinets and machines stand back a little at the floor. */
const PLINTH_M = { height: 0.07, depth: 0.03 } as const;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

interface Size {
  readonly centre: Point;
  readonly w: number;
  readonly d: number;
  readonly min: number;
  readonly max: number;
  readonly areaM2: number;
}
const sizeOf = (outline: readonly Point[]): Size => {
  const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { centre: [(x0 + x1) / 2, (y0 + y1) / 2], w: x1 - x0, d: y1 - y0, min: Math.min(x1 - x0, y1 - y0), max: Math.max(x1 - x0, y1 - y0), areaM2: polygonAreaM2(outline) };
};
const rectangle = ([x, y]: Point, w: number, d: number): Point[] => CORNERS.map(([sx, sy]): Point => [x + (sx * w) / 2, y + (sy * d) / 2]);
/** The same outline, smaller by about `by` on each side. */
const shrunk = (outline: readonly Point[], by: number): Point[] => {
  const { centre: [cx, cy], w, d } = sizeOf(outline);
  const [kx, ky] = [Math.max(0.2, 1 - (2 * by) / w), Math.max(0.2, 1 - (2 * by) / d)];
  return outline.map(([x, y]): Point => [cx + (x - cx) * kx, cy + (y - cy) * ky]);
};
/** An outline inside another one: a detail on top of it, not a part beside it. */
const within = (inner: readonly Point[], outer: readonly Point[]): boolean => contains([outer], sizeOf(inner).centre) && polygonAreaM2(inner) < polygonAreaM2(outer);
/** 1 for a circle, small for a star. */
const roundness = (outline: readonly Point[]): number => (4 * Math.PI * polygonAreaM2(outline)) / perimeterM(outline) ** 2;

/** Same numbers for the same item every time, so that a picture can be compared with an earlier one. */
const random = (seed: number): (() => number) => {
  let state = Math.floor(Math.abs(seed) * 1e6) % 2147483647 || 1;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
};

type Body = ItemShape['bodies'][number];

/** `central`: much larger than the other bodies of the item, as a table among its chairs. */
const kindOf = (category: Item['category'], { outlineM, cellsM }: Body, central: boolean): ItemKind => {
  const { min, max } = sizeOf(outlineM);
  if (category === 'lighting') return 'lamp';
  if (category === 'equipment') return max > 6 * min && min <= 1.6 && max > 4 ? 'conveyor' : 'machine';
  if (min < 0.08) return 'panel';
  if (category === 'fixture') return max <= 0.95 ? 'toilet' : 'counter';
  const round = roundness(outlineM);
  if (outlineM.length >= 16 && (round < 0.45 || (round > 0.8 && cellsM.length >= 6)) && max < 2.5 * min) return 'plant';
  if (!central && max <= 0.95 && min >= 0.3 && max <= 1.7 * min) return 'seat';
  if (min >= 0.65 && min <= 1.15 && max >= 1.1 && cellsM.length >= 3 && cellsM.some((c) => { const s = sizeOf(c); return s.min <= 0.3 && s.max >= 0.6 * max; })) return 'sofa';
  const [ring, inner] = [cellsM[0], cellsM[1]];
  // One large outline in the middle of another, too deep to be a table with a screen on it.
  if (cellsM.length === 2 && ring && inner && min >= 1 && within(inner, ring) && polygonAreaM2(inner) >= 0.25 * polygonAreaM2(outlineM)) return 'display';
  return min <= 0.55 && !central ? 'cabinet' : 'table';
};

/** Cells with gaps between them. The gaps are filled with a darker body that ends a little lower. `foot` is what stands on the floor. */
const layered = (body: Body, surface: Surface, seam: Surface, topOf: (cell: Size, main: Size) => number, foot = seam): Solid[] => {
  const cells = body.cellsM.length > 0 ? body.cellsM : [body.outlineM];
  const sizes = cells.map(sizeOf);
  const [main] = sizes;
  if (!main) return [];
  const tops = sizes.map((s) => topOf(s, main));
  const base = Math.min(...tops) - SEAM_M;
  return [
    { surface: foot, outline: shrunk(body.outlineM, PLINTH_M.depth), fromM: 0, toM: base - SEAM_M },
    ...(body.cellsM.length > 0 ? [{ surface: seam, outline: body.outlineM, fromM: base - SEAM_M, toM: base }] : []),
    ...cells.map((outline, i): Solid => ({ surface, outline, fromM: PLINTH_M.height, toM: tops[i] ?? base })),
  ];
};

/** Four legs under the corners of a seat or a top, or one foot in the middle. */
const legs = ({ centre: [x, y], w, d, min }: Size, topM: number, thick: number, single: boolean): Solid[] => {
  const leg = (outline: Point[], toM: number): Solid => ({ surface: 'leg', outline, fromM: 0, toM });
  if (!single) return CORNERS.map(([sx, sy]) => leg(rectangle([x + sx * (w / 2 - thick), y + sy * (d / 2 - thick)], thick, thick), topM));
  return [leg(rectangle([x, y], thick * 1.6, thick * 1.6), topM), leg(rectangle([x, y], min * 0.8, thick), thick), leg(rectangle([x, y], thick, min * 0.8), thick)];
};

const seat = (body: Body): Solid[] => {
  const size = sizeOf(body.outlineM);
  const cells = body.cellsM.length > 0 ? body.cellsM : [body.outlineM];
  const [main] = cells.map(sizeOf);
  if (!main) return [];
  const [top, under] = [0.45, 0.37];
  const foot = roundness(body.outlineM) > 0.85 || cells.length >= 3;
  return [
    ...legs(foot ? main : size, under, 0.035, foot),
    ...(body.cellsM.length > 0 ? [{ surface: 'seat-seam' as const, outline: body.outlineM, fromM: under, toM: top - SEAM_M }] : []),
    // Narrow strips beside the seat are its back and arms.
    ...cells.map((outline, i): Solid => ({ surface: 'seat', outline, fromM: under + 0.01, toM: i > 0 && sizeOf(outline).min <= 0.4 * size.min ? HEIGHT_M.seat : top })),
  ];
};

const table = (body: Body): Solid[] => {
  const size = sizeOf(body.outlineM);
  const cells = body.cellsM.map((outline) => ({ outline, size: sizeOf(outline) }));
  const [main] = cells;
  // Chairs that were drawn touching the table are cells of the same body.
  const chairs = main ? cells.filter((c) => c.size.areaM2 >= 0.1 && c.size.areaM2 <= 0.4 && c.size.max <= 0.75 && c.size.areaM2 < 0.4 * main.size.areaM2 && c.size.max < 1.7 * c.size.min) : [];
  const atTable = main !== undefined && chairs.length >= 2;
  const top = atTable ? main.outline : body.outlineM;
  const topSize = atTable ? main.size : size;
  const solids: Solid[] = [{ surface: 'wood', outline: top, fromM: HEIGHT_M.table - 0.035, toM: HEIGHT_M.table }];
  if (topSize.areaM2 > 0.85 * topSize.w * topSize.d) {
    solids.push(...legs(topSize, HEIGHT_M.table - 0.035, 0.05, false));
  } else if (roundness(top) < 0.8) solids.push({ surface: 'wood-seam', outline: top, fromM: 0, toM: HEIGHT_M.table - 0.035 });
  else solids.push(...legs(topSize, HEIGHT_M.table - 0.035, 0.05, true));
  if (atTable) return [...solids, ...chairs.flatMap((c) => seat({ outlineM: body.cellsM[cells.indexOf(c)] ?? [], cellsM: [] }))];
  // Small things drawn on the top, such as a monitor.
  for (const c of cells) {
    if (c === main || c.size.areaM2 >= 0.2 * size.areaM2) continue;
    // Screens are drawn from above as thin strips, keyboards are less narrow.
    const screen = c.size.min <= 0.14 && c.size.max >= 0.3 && c.size.max >= 4 * c.size.min;
    if (screen) solids.push({ surface: 'device', outline: shrunk(c.outline, c.size.max * 0.4), fromM: HEIGHT_M.table, toM: HEIGHT_M.table + 0.1 });
    solids.push({ surface: 'device', outline: c.outline, fromM: HEIGHT_M.table + (screen ? 0.1 : 0), toM: HEIGHT_M.table + (screen ? 0.42 : 0.04) });
  }
  return solids;
};

const plant = (body: Body): Solid[] => {
  const { centre, w, d, min } = sizeOf(body.outlineM);
  const next = random(w * 7.3 + d * 3.1 + body.outlineM.length);
  const solids: Solid[] = [{ surface: 'pot', outline: rectangle(centre, min * 0.4, min * 0.4), fromM: 0, toM: 0.4 }];
  const leaves = Math.min(40, Math.max(14, Math.round(w * d * 40)));
  for (let i = 0; i < leaves; i += 1) {
    const [turn, out] = [next() * 2 * Math.PI, Math.sqrt(next())];
    const [x, y] = [centre[0] + Math.cos(turn) * out * w * 0.38, centre[1] + Math.sin(turn) * out * d * 0.38];
    const [long, wide, angle] = [min * (0.16 + 0.1 * next()), min * (0.07 + 0.04 * next()), turn + (next() - 0.5)];
    const outline = Array.from({ length: 8 }, (_, k): Point => {
      const t = (k * Math.PI) / 4;
      const [u, v] = [Math.cos(t) * long, Math.sin(t) * wide];
      return [x + u * Math.cos(angle) - v * Math.sin(angle), y + u * Math.sin(angle) + v * Math.cos(angle)];
    });
    const top = HEIGHT_M.plant * (0.95 - 0.45 * out) + 0.12 * next() * HEIGHT_M.plant * 0.4;
    solids.push({ surface: next() < 0.45 ? 'leaf-light' : 'leaf', outline, fromM: top - 0.03, toM: Math.min(HEIGHT_M.plant, top) });
  }
  return solids;
};

const counter = (body: Body): Solid[] => {
  const top = HEIGHT_M.counter;
  const [main, ...others] = body.cellsM.map((outline) => ({ outline, size: sizeOf(outline) }));
  return [
    { surface: 'cabinet', outline: shrunk(body.outlineM, PLINTH_M.depth), fromM: 0, toM: top - 0.13 },
    { surface: 'ceramic', outline: body.outlineM, fromM: top - 0.13, toM: top - 0.01 },
    ...others.filter((c) => main && c.size.areaM2 < 0.5 * main.size.areaM2 && c.size.min > 0.2).map((c): Solid => ({ surface: 'bowl', outline: c.outline, fromM: top - 0.01, toM: top })),
  ];
};

const machine = ({ outlineM, cellsM }: Body): Solid[] => {
  const height = HEIGHT_M.machine;
  const cells = cellsM.length > 0 ? cellsM : [outlineM];
  const parts = cells.map((outline) => ({ outline, areaM2: polygonAreaM2(outline), holds: cells.some((c) => c !== outline && within(c, outline)), on: cells.filter((c) => c !== outline && within(outline, c)).length }));
  const largest = Math.max(...parts.map((p) => p.areaM2));
  const share = (areaM2: number) => Math.min(1, Math.sqrt(areaM2 / largest));
  const low = 0.4 * height;
  const flat = parts.every((p) => p.on === 0 && !p.holds);
  return [
    { surface: 'metal-dark', outline: outlineM, fromM: 0, toM: low - SEAM_M },
    // Parts beside each other step down with their size. Details inside a part stand on it.
    ...parts.filter((p) => p.on === 0).map((p): Solid => ({ surface: 'metal', outline: p.outline, fromM: low - SEAM_M, toM: height * (flat ? 0.55 + 0.45 * share(p.areaM2) : 0.5 + 0.32 * share(p.areaM2)) })),
    ...parts.filter((p) => p.on > 0).sort((a, b) => b.areaM2 - a.areaM2).map((p, i): Solid => ({
      surface: p.on > 1 ? 'metal-dark' : i % 2 === 0 ? 'metal-mid' : 'metal', outline: p.outline, fromM: height * 0.55, toM: height * Math.min(1, 0.86 + 0.06 * p.on + 0.05 * (i % 2)),
    })),
  ];
};

/** Rack of a store. Goods drawn on its top most likely stand on the levels below as well. */
const rack = ({ outlineM, cellsM }: Body): Solid[] => {
  const top = 0.82 * HEIGHT_M.machine;
  const { centre: [x, y], w, d } = sizeOf(outlineM);
  const goods = cellsM.filter((c) => cellsM.some((o) => o !== c && within(c, o)) || polygonAreaM2(c) < 0.6 * polygonAreaM2(outlineM));
  const levels = [0.14, 0.14 + (top - 0.14) / 2, top];
  const [along, bays] = [w >= d, Math.max(1, Math.round(Math.max(w, d) / 2.7))];
  const posts = Array.from({ length: bays + 1 }, (_, i) => i / bays - 0.5).flatMap((t) => [-1, 1].map((side): Solid => ({
    surface: 'metal-dark', fromM: 0, toM: top,
    outline: rectangle(along ? [x + t * (w - 0.1), y + side * (d / 2 - 0.05)] : [x + side * (w / 2 - 0.05), y + t * (d - 0.1)], 0.09, 0.09),
  })));
  return [...posts, ...levels.flatMap((level, i): Solid[] => [
    { surface: 'metal', outline: outlineM, fromM: level - 0.08, toM: level },
    ...goods.map((outline): Solid => ({ surface: 'carton', outline, fromM: level, toM: i === 2 ? HEIGHT_M.machine : level + (top - 0.14) * 0.38 })),
  ])];
};

const display = ({ outlineM, cellsM }: Body): Solid[] => [
  { surface: 'cabinet', outline: outlineM, fromM: 0, toM: 0.45 },
  { surface: 'metal-mid', outline: cellsM[1] ?? outlineM, fromM: 0.45, toM: HEIGHT_M.display },
];

const conveyor = (body: Body): Solid[] => {
  const { centre, w, d } = sizeOf(body.outlineM);
  const top = HEIGHT_M.conveyor;
  const rail = Math.min(0.12, Math.min(w, d) * 0.12);
  const along = w >= d;
  const under = top - 0.25;
  const pairs = Math.max(1, Math.round(Math.max(w, d) / 1.8));
  const feet = Array.from({ length: pairs + 1 }, (_, i) => i / pairs - 0.5).flatMap((t) => [-1, 1].map((sign): Solid => ({
    surface: 'metal-dark', fromM: 0, toM: under,
    outline: rectangle(along ? [centre[0] + t * (w - 0.3), centre[1] + sign * (d / 2 - 0.08)] : [centre[0] + sign * (w / 2 - 0.08), centre[1] + t * (d - 0.3)], 0.08, 0.08),
  })));
  const side = (sign: 1 | -1): Solid => ({
    surface: 'metal', fromM: under, toM: top,
    outline: along ? rectangle([centre[0], centre[1] + sign * (d / 2 - rail / 2)], w, rail) : rectangle([centre[0] + sign * (w / 2 - rail / 2), centre[1]], rail, d),
  });
  const inner = along ? rectangle(centre, w, d - 2 * rail) : rectangle(centre, w - 2 * rail, d);
  const [main] = body.cellsM.map(sizeOf);
  const stations = body.cellsM.slice(1).filter((c) => main && sizeOf(c).areaM2 >= 0.02 * main.areaM2);
  return [...feet, side(1), side(-1), { surface: 'belt', outline: inner, fromM: under + 0.02, toM: top - 0.08 }, ...stations.map((outline): Solid => ({ surface: 'metal', outline, fromM: top - 0.08, toM: top }))];
};

const bed = ({ outlineM }: Body): Solid[] => {
  const { centre: [x, y], w, d } = sizeOf(outlineM);
  // The head is at the end where y is largest.
  const pillows = w > 1.35 ? [-0.24, 0.24].map((t) => t * w) : [0];
  return [
    { surface: 'wood', outline: outlineM, fromM: 0.08, toM: 0.28 },
    { surface: 'wood', outline: rectangle([x, y + d / 2 - 0.03], w, 0.06), fromM: 0, toM: HEIGHT_M.bed },
    { surface: 'linen', outline: rectangle([x, y - 0.03], w - 0.06, d - 0.1), fromM: 0.28, toM: 0.48 },
    { surface: 'blanket', outline: rectangle([x, y - d * 0.17], w - 0.02, d * 0.64), fromM: 0.3, toM: 0.53 },
    ...pillows.map((dx): Solid => ({ surface: 'linen', outline: rectangle([x + dx, y + d / 2 - 0.32], Math.min(0.66, w * 0.42), 0.38), fromM: 0.48, toM: 0.6 })),
  ];
};

const television = ({ outlineM }: Body): Solid[] => {
  const { centre: [x, y], w, d } = sizeOf(outlineM);
  return [
    { surface: 'cabinet-seam', outline: shrunk(outlineM, PLINTH_M.depth), fromM: 0, toM: PLINTH_M.height },
    { surface: 'cabinet', outline: outlineM, fromM: PLINTH_M.height, toM: 0.45 },
    { surface: 'device', outline: rectangle([x, y + d * 0.1], w * 0.2, 0.18), fromM: 0.45, toM: 0.5 },
    { surface: 'device', outline: rectangle([x, y + d * 0.1], w * 0.72, 0.05), fromM: 0.5, toM: HEIGHT_M.television },
  ];
};

/** Counter whose first inner cell is the sink and whose second one is the hob. */
const kitchen = (body: Body): Solid[] => {
  const top = HEIGHT_M.kitchen;
  const [, sink, hob] = body.cellsM;
  return [
    { surface: 'cabinet-seam', outline: shrunk(body.outlineM, PLINTH_M.depth), fromM: 0, toM: PLINTH_M.height },
    { surface: 'cabinet', outline: body.outlineM, fromM: PLINTH_M.height, toM: top - 0.04 },
    { surface: 'ceramic', outline: body.outlineM, fromM: top - 0.04, toM: top - 0.005 },
    ...(sink ? [{ surface: 'metal-mid' as const, outline: sink, fromM: top - 0.005, toM: top }] : []),
    ...(hob ? [{ surface: 'device' as const, outline: hob, fromM: top - 0.005, toM: top }] : []),
  ];
};

const bath = ({ outlineM }: Body): Solid[] => {
  const { centre: [x, y], w, d } = sizeOf(outlineM);
  const rim = 0.08;
  const side = (at: Point, sw: number, sd: number): Solid => ({ surface: 'ceramic', outline: rectangle(at, sw, sd), fromM: 0, toM: HEIGHT_M.bath });
  return [
    side([x, y - d / 2 + rim / 2], w, rim), side([x, y + d / 2 - rim / 2], w, rim), side([x - w / 2 + rim / 2, y], rim, d - 2 * rim), side([x + w / 2 - rim / 2, y], rim, d - 2 * rim),
    { surface: 'bowl', outline: rectangle([x, y], w - 2 * rim, d - 2 * rim), fromM: 0, toM: 0.16 },
  ];
};

const shower = ({ outlineM }: Body): Solid[] => {
  const { centre: [x, y], w, d } = sizeOf(outlineM);
  return [
    { surface: 'ceramic', outline: outlineM, fromM: 0, toM: 0.06 }, { surface: 'bowl', outline: shrunk(outlineM, 0.07), fromM: 0.06, toM: 0.065 },
    { surface: 'metal', outline: rectangle([x, y + d / 2 - 0.03], 0.03, 0.03), fromM: 0.9, toM: HEIGHT_M.shower },
    { surface: 'metal', outline: rectangle([x, y + d / 2 - 0.18], Math.min(0.22, w / 3), 0.28), fromM: HEIGHT_M.shower - 0.04, toM: HEIGHT_M.shower },
  ];
};

const floorLamp = ({ outlineM }: Body): Solid[] => {
  const { centre, min } = sizeOf(outlineM);
  const top = HEIGHT_M['floor-lamp'];
  return [
    { surface: 'leg', outline: shrunk(outlineM, min * 0.18), fromM: 0, toM: 0.025 }, { surface: 'leg', outline: rectangle(centre, 0.025, 0.025), fromM: 0.025, toM: top - 0.25 },
    { surface: 'glow', outline: outlineM, fromM: top - 0.28, toM: top },
  ];
};

const solidsOf = (kind: ItemKind, body: Body): Solid[] => {
  switch (kind) {
    case 'seat': return seat(body);
    case 'sofa': return layered(body, 'sofa', 'sofa-seam', (c) => (c.min <= 0.3 ? HEIGHT_M.sofa : 0.44));
    case 'table': return table(body);
    case 'cabinet': return layered(body, 'cabinet', 'cabinet-seam', () => HEIGHT_M.cabinet);
    case 'panel': return [{ surface: 'cabinet', outline: body.outlineM, fromM: 0, toM: HEIGHT_M.panel }];
    case 'display': return display(body);
    case 'plant': return plant(body);
    // The tank stands behind the bowl.
    case 'toilet': return layered(body, 'ceramic', 'ceramic-seam', (c, main) => (c !== main && c.max > 1.8 * c.min && c.areaM2 < 0.6 * main.areaM2 ? HEIGHT_M.toilet : 0.42), 'ceramic');
    case 'counter': return counter(body);
    case 'machine': return machine(body);
    case 'conveyor': return conveyor(body);
    case 'lamp': return [{ surface: 'glow', outline: body.outlineM, fromM: 0, toM: HEIGHT_M.lamp }];
    case 'floor-lamp': return floorLamp(body);
    case 'bed': return bed(body);
    case 'television': return television(body);
    case 'kitchen': return kitchen(body);
    case 'bath': return bath(body);
    case 'shower': return shower(body);
    case 'rack': return rack(body);
  }
};

/**
 * What an item probably is, from its category and its size, and a simple solid for it. The outline comes from the
 * drawing; the kind and all heights are estimates. Machines that hold smaller parts are racks in a `store`. What a
 * thing from the catalogue is, is known by its `model`.
 */
export const itemModel = (category: Item['category'], shape: Pick<ItemShape, 'widthM' | 'depthM'> & { readonly bodies?: ItemShape['bodies'] }, store = false, model?: string): ItemModel => {
  const bodies = shape.bodies ?? [{ outlineM: rectangle([0, 0], shape.widthM, shape.depthM).map(([x, y]): [number, number] => [x, y]), cellsM: [] }];
  const areas = bodies.map((b) => polygonAreaM2(b.outlineM));
  const largest = areas.indexOf(Math.max(...areas));
  const central = bodies.length >= 3 && areas.every((a, i) => i === largest || a <= 0.55 * (areas[largest] ?? 0));
  const known = catalogueItem(model)?.kind;
  const kinds = bodies.map((b, i) => (i === largest && known ? known : kindOf(category, b, central && i === largest)));
  const solids = bodies.flatMap((b, i) => (store && kinds[i] === 'machine' && b.cellsM.length > 1 ? rack(b) : solidsOf(kinds[i] ?? 'machine', b)));
  const kind = kinds[largest] ?? 'machine';
  // What stands on a desk does not make the desk higher. A television is what stands there.
  const tops = solids.filter((s) => s.surface !== 'device' || kind === 'television').map((s) => s.toM);
  return { kind, heightM: tops.length > 0 ? Math.max(...tops) : HEIGHT_M[kind], solids };
};

/** Estimated height by the kind of an item, or null for machines and lamps: the rules for a drawing know those better. */
export const usualHeight = (category: Item['category'], shape: ItemShape | undefined): Extract<Item['heightM'], { basis: 'assumed' }> | null => {
  if (!shape) return null;
  const { kind, heightM } = itemModel(category, shape);
  return kind === 'machine' || kind === 'lamp' ? null : { basis: 'assumed', value: Math.round(heightM * 1000) / 1000, rule: `usual height: ${kind}` };
};

/** Light of a lamp the drawing says nothing about: that of a usual panel. */
export const USUAL_LIGHT = { fluxLm: 4000, colourK: 4000 } as const;
/** Height of the lower side of an item above the floor. Drawings do not tell how high their lamps hang, so those are put under the ceiling. */
export const mountM = (item: Pick<Item, 'category' | 'model' | 'positionM' | 'heightM'>, space: Pick<Space, 'ceilingHeightM'> | undefined): number => (
  item.category === 'lighting' && item.model === undefined && item.positionM[2] === 0 && space ? Math.max(0, space.ceilingHeightM.value - item.heightM.value) : item.positionM[2]
);
