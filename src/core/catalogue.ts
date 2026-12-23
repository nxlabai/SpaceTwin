import type { ItemKind } from './item-model.ts';
import type { FloorPlan, ItemShape } from './schema/index.ts';

type Category = FloorPlan['items'][number]['category'];

/** Something that can be put on a plan without a block in a drawing. All sizes are usual ones, not those of a product. */
export interface CatalogueItem {
  readonly id: string;
  readonly name: { readonly ko: string; readonly en: string };
  readonly category: Category;
  readonly kind: ItemKind;
  readonly widthM: number;
  readonly depthM: number;
  /** Of the highest part. With a table that is the back of its chairs. */
  readonly heightM: number;
  /** Lamps hang from the ceiling, or this far above the floor. */
  readonly mount?: 'ceiling' | number;
  /** Typical light, which the user can replace by the data of the lamp. `spacingM`: usual distance between two of them. */
  readonly light?: { readonly fluxLm: number; readonly colourK: number; readonly spacingM: number };
  readonly bodies: ItemShape['bodies'];
}

type Ring = [number, number][];
/** To a tenth of a millimetre, and without the -0 that a file cannot hold. */
const exact = (v: number): number => Math.round(v * 1e4) / 1e4 || 0;
const box = (x: number, y: number, w: number, d: number): Ring => [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]].map(([px = 0, py = 0]) => [exact(px), exact(py)]);
const round = (x: number, y: number, r: number, corners = 20): Ring => Array.from({ length: corners }, (_, i) => {
  const t = (i * 2 * Math.PI) / corners;
  return [exact(x + r * Math.cos(t)), exact(y + r * Math.sin(t))];
});
const body = (outlineM: Ring, ...cellsM: Ring[]): ItemShape['bodies'][number] => ({ outlineM, cellsM });
/** Chair with its back on the side away from `towards`: 1 for a table above it, -1 for one below. */
const chair = (x: number, y: number, towards: 1 | -1 = 1): ItemShape['bodies'][number] => body(box(x, y, 0.48, 0.5), box(x, y + towards * 0.05, 0.46, 0.4), box(x, y - towards * 0.2, 0.44, 0.08));
/** Chairs along both long sides of a table, `reach` from its middle line. */
const rows = (count: number, pitch: number, reach: number): ItemShape['bodies'] => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch).flatMap((x) => [chair(x, -reach), chair(x, reach, -1)]);

export const CATALOGUE = [
  { id: 'desk', name: { ko: '책상과 의자', en: 'Desk and chair' }, category: 'furniture', kind: 'table', widthM: 1.4, depthM: 1.35, heightM: 0.8, bodies: [body(box(0, 0.325, 1.4, 0.7), box(0, 0.325, 1.38, 0.68), box(0, 0.52, 0.6, 0.05), box(0, 0.2, 0.44, 0.15)), chair(0, -0.425)] },
  { id: 'meeting-table', name: { ko: '회의 탁자(8인)', en: 'Meeting table for 8' }, category: 'furniture', kind: 'table', widthM: 3, depthM: 2.3, heightM: 0.8, bodies: [body(box(0, 0, 3, 1.2)), ...rows(4, 0.72, 0.9)] },
  { id: 'dining-table', name: { ko: '식탁(4인)', en: 'Dining table for 4' }, category: 'furniture', kind: 'table', widthM: 1.4, depthM: 1.7, heightM: 0.8, bodies: [body(box(0, 0, 1.4, 0.8)), ...rows(2, 0.66, 0.6)] },
  { id: 'round-table', name: { ko: '원탁(4인)', en: 'Round table for 4' }, category: 'furniture', kind: 'table', widthM: 1.76, depthM: 1.76, heightM: 0.8, bodies: [body(round(0, 0, 0.45)), ...([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([x, y]) => body(round(0.68 * x, 0.68 * y, 0.2)))] },
  { id: 'low-table', name: { ko: '낮은 탁자', en: 'Coffee table' }, category: 'furniture', kind: 'table', widthM: 1.1, depthM: 0.6, heightM: 0.4, bodies: [body(box(0, 0, 1.1, 0.6))] },
  { id: 'chair', name: { ko: '의자', en: 'Chair' }, category: 'furniture', kind: 'seat', widthM: 0.48, depthM: 0.5, heightM: 0.8, bodies: [chair(0, 0)] },
  { id: 'sofa', name: { ko: '소파(3인)', en: 'Sofa for 3' }, category: 'furniture', kind: 'sofa', widthM: 2.1, depthM: 0.9, heightM: 0.75, bodies: [body(box(0, 0, 2.1, 0.9), ...[-0.58, 0, 0.58].map((x) => box(x, -0.1, 0.56, 0.68)), box(0, 0.35, 2.08, 0.18), box(-0.96, -0.1, 0.16, 0.68), box(0.96, -0.1, 0.16, 0.68))] },
  { id: 'bed', name: { ko: '침대(퀸)', en: 'Queen bed' }, category: 'furniture', kind: 'bed', widthM: 1.6, depthM: 2.1, heightM: 0.95, bodies: [body(box(0, 0, 1.6, 2.1))] },
  { id: 'single-bed', name: { ko: '침대(싱글)', en: 'Single bed' }, category: 'furniture', kind: 'bed', widthM: 1.1, depthM: 2.1, heightM: 0.95, bodies: [body(box(0, 0, 1.1, 2.1))] },
  { id: 'cabinet', name: { ko: '낮은 수납장', en: 'Low cabinet' }, category: 'furniture', kind: 'cabinet', widthM: 1.2, depthM: 0.4, heightM: 0.9, bodies: [body(box(0, 0, 1.2, 0.4), box(-0.3, 0, 0.58, 0.38), box(0.3, 0, 0.58, 0.38))] },
  { id: 'wardrobe', name: { ko: '옷장·키 큰 수납장', en: 'Wardrobe, tall cabinet' }, category: 'furniture', kind: 'cabinet', widthM: 1.8, depthM: 0.6, heightM: 2.1, bodies: [body(box(0, 0, 1.8, 0.6), box(-0.6, 0, 0.58, 0.58), box(0, 0, 0.58, 0.58), box(0.6, 0, 0.58, 0.58))] },
  { id: 'television', name: { ko: 'TV와 TV장', en: 'Television on a cabinet' }, category: 'furniture', kind: 'television', widthM: 1.8, depthM: 0.4, heightM: 1.25, bodies: [body(box(0, 0, 1.8, 0.4))] },
  { id: 'reception', name: { ko: '안내 데스크', en: 'Reception desk' }, category: 'furniture', kind: 'cabinet', widthM: 2.4, depthM: 0.7, heightM: 1.05, bodies: [body(box(0, 0, 2.4, 0.7), box(-0.6, 0, 1.18, 0.68), box(0.6, 0, 1.18, 0.68))] },
  { id: 'plant', name: { ko: '화분', en: 'Potted plant' }, category: 'furniture', kind: 'plant', widthM: 0.7, depthM: 0.7, heightM: 1.1, bodies: [body(round(0, 0, 0.35))] },
  { id: 'kitchen', name: { ko: '싱크대', en: 'Kitchen counter' }, category: 'fixture', kind: 'kitchen', widthM: 2.4, depthM: 0.6, heightM: 0.86, bodies: [body(box(0, 0, 2.4, 0.6), box(0, 0, 2.4, 0.6), box(-0.6, 0, 0.72, 0.42), box(0.7, 0, 0.58, 0.46))] },
  { id: 'fridge', name: { ko: '냉장고', en: 'Refrigerator' }, category: 'fixture', kind: 'cabinet', widthM: 0.9, depthM: 0.8, heightM: 1.8, bodies: [body(box(0, 0, 0.9, 0.8), box(-0.225, 0, 0.44, 0.78), box(0.225, 0, 0.44, 0.78))] },
  { id: 'toilet', name: { ko: '양변기', en: 'Toilet' }, category: 'fixture', kind: 'toilet', widthM: 0.4, depthM: 0.7, heightM: 0.75, bodies: [body(box(0, 0, 0.4, 0.7), round(0, -0.1, 0.19), box(0, 0.25, 0.39, 0.18))] },
  { id: 'washbasin', name: { ko: '세면대', en: 'Washbasin' }, category: 'fixture', kind: 'counter', widthM: 0.8, depthM: 0.5, heightM: 0.85, bodies: [body(box(0, 0, 0.8, 0.5), box(0, 0, 0.8, 0.5), round(0, -0.02, 0.18))] },
  { id: 'bathtub', name: { ko: '욕조', en: 'Bathtub' }, category: 'fixture', kind: 'bath', widthM: 1.6, depthM: 0.75, heightM: 0.56, bodies: [body(box(0, 0, 1.6, 0.75))] },
  { id: 'shower', name: { ko: '샤워기와 받침', en: 'Shower' }, category: 'fixture', kind: 'shower', widthM: 0.9, depthM: 0.9, heightM: 2, bodies: [body(box(0, 0, 0.9, 0.9))] },
  { id: 'machine', name: { ko: '생산설비(일반)', en: 'Machine' }, category: 'equipment', kind: 'machine', widthM: 2.4, depthM: 1.6, heightM: 2, bodies: [body(box(0, 0, 2.4, 1.6), box(-0.3, 0, 1.78, 1.58), box(0.9, 0.2, 0.58, 1.18), box(-0.3, 0.1, 1.1, 0.9))] },
  { id: 'conveyor', name: { ko: '컨베이어', en: 'Conveyor' }, category: 'equipment', kind: 'conveyor', widthM: 6, depthM: 0.8, heightM: 0.95, bodies: [body(box(0, 0, 6, 0.8))] },
  { id: 'rack', name: { ko: '적재 선반', en: 'Storage rack' }, category: 'equipment', kind: 'rack', widthM: 2.7, depthM: 1.1, heightM: 2.4, bodies: [body(box(0, 0, 2.7, 1.1), box(0, 0, 2.7, 1.1), box(-0.86, 0, 0.76, 0.9), box(0, 0, 0.76, 0.9), box(0.86, 0, 0.76, 0.9))] },
  { id: 'workbench', name: { ko: '작업대', en: 'Workbench' }, category: 'equipment', kind: 'table', widthM: 1.8, depthM: 0.8, heightM: 0.85, bodies: [body(box(0, 0, 1.8, 0.8))] },
  { id: 'switchboard', name: { ko: '전기 제어반', en: 'Switchboard' }, category: 'equipment', kind: 'cabinet', widthM: 1.6, depthM: 0.6, heightM: 2, bodies: [body(box(0, 0, 1.6, 0.6), box(-0.4, 0, 0.78, 0.58), box(0.4, 0, 0.78, 0.58))] },
  { id: 'led-panel', name: { ko: 'LED 평판등(600×600)', en: 'LED panel 600 × 600' }, category: 'lighting', kind: 'lamp', widthM: 0.6, depthM: 0.6, heightM: 0.05, mount: 'ceiling', light: { fluxLm: 4000, colourK: 4000, spacingM: 2.4 }, bodies: [body(box(0, 0, 0.6, 0.6))] },
  { id: 'linear-lamp', name: { ko: 'LED 선형등', en: 'Linear LED lamp' }, category: 'lighting', kind: 'lamp', widthM: 1.2, depthM: 0.12, heightM: 0.06, mount: 'ceiling', light: { fluxLm: 4000, colourK: 5000, spacingM: 2.4 }, bodies: [body(box(0, 0, 1.2, 0.12))] },
  { id: 'high-bay', name: { ko: '공장등', en: 'High-bay lamp' }, category: 'lighting', kind: 'lamp', widthM: 0.36, depthM: 0.36, heightM: 0.2, mount: 'ceiling', light: { fluxLm: 20000, colourK: 5000, spacingM: 6 }, bodies: [body(round(0, 0, 0.18))] },
  { id: 'ceiling-lamp', name: { ko: '방등', en: 'Ceiling lamp' }, category: 'lighting', kind: 'lamp', widthM: 0.5, depthM: 0.5, heightM: 0.08, mount: 'ceiling', light: { fluxLm: 3500, colourK: 4000, spacingM: 3 }, bodies: [body(round(0, 0, 0.25))] },
  { id: 'downlight', name: { ko: '매입등', en: 'Downlight' }, category: 'lighting', kind: 'lamp', widthM: 0.12, depthM: 0.12, heightM: 0.04, mount: 'ceiling', light: { fluxLm: 800, colourK: 3000, spacingM: 1.2 }, bodies: [body(round(0, 0, 0.06, 12))] },
  { id: 'pendant', name: { ko: '식탁등', en: 'Pendant lamp' }, category: 'lighting', kind: 'lamp', widthM: 0.4, depthM: 0.4, heightM: 0.25, mount: 1.55, light: { fluxLm: 1000, colourK: 3000, spacingM: 1.5 }, bodies: [body(round(0, 0, 0.2))] },
  { id: 'floor-lamp', name: { ko: '스탠드 조명', en: 'Floor lamp' }, category: 'lighting', kind: 'floor-lamp', widthM: 0.4, depthM: 0.4, heightM: 1.6, mount: 0, light: { fluxLm: 800, colourK: 2700, spacingM: 3 }, bodies: [body(round(0, 0, 0.2))] },
] as const satisfies readonly CatalogueItem[];

const BY_ID = new Map<string, CatalogueItem>(CATALOGUE.map((c) => [c.id, c]));
export const catalogueItem = (id: string | undefined): CatalogueItem | undefined => (id === undefined ? undefined : BY_ID.get(id));

/** Blocks of drawings have other names, so the two never meet. */
export const definitionOf = (id: string): string => `catalogue:${id}`;
export const catalogueShape = ({ id, widthM, depthM, bodies }: CatalogueItem): ItemShape => ({ definitionId: definitionOf(id), widthM, depthM, bodies });
