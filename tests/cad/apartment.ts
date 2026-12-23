import { currentPlan, change, openSession } from '../../src/cad/edits/session.ts';
import type { Findings } from '../../src/cad/edits/session.ts';
import { contains } from '../../src/core/geometry.ts';
import type { Point } from '../../src/core/geometry.ts';
import { catalogueItem } from '../../src/core/catalogue.ts';
import type { EditCommand, FloorPlan } from '../../src/core/schema/index.ts';
import { blankFindings } from '../../src/presets/blank.ts';
import { lampRows } from '../../src/scene/place.ts';

export const APARTMENT_FILE = new URL('../../src/presets/apartment.json', import.meta.url);

type Box = readonly [x0: number, y0: number, x1: number, y1: number];
const ring = ([x0, y0, x1, y1]: Box): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const [OUTER_M, INNER_M] = [0.2, 0.12];

/** An invented home of about 84 m² between its outer walls. Sizes are middle to middle of the walls; south is below. */
const ROOMS: readonly { readonly ko: string; readonly en: string; readonly type: string; readonly at: Point; readonly box?: Box; readonly ceilingM?: number }[] = [
  { ko: '안방', en: 'Main bedroom', type: 'bedroom', at: [1.9, 3.6], box: [0, 1.5, 3.8, 5.7] },
  { ko: '드레스룸', en: 'Dressing room', type: 'bedroom', at: [0.95, 7.2], box: [0, 5.7, 1.9, 8.7] },
  { ko: '부부욕실', en: 'Bathroom 2', type: 'bathroom', at: [2.85, 7.2], box: [1.9, 5.7, 3.8, 8.7], ceilingM: 2.2 },
  { ko: '침실 2', en: 'Bedroom 2', type: 'bedroom', at: [10.3, 3], box: [8.4, 1.5, 12.2, 4.5] },
  { ko: '욕실', en: 'Bathroom 1', type: 'bathroom', at: [8.5, 7.2], box: [7.5, 5.7, 9.5, 8.7], ceilingM: 2.2 },
  { ko: '침실 3', en: 'Bedroom 3', type: 'bedroom', at: [10.85, 7.2], box: [9.5, 5.7, 12.2, 8.7] },
  { ko: '현관', en: 'Entrance', type: 'entrance', at: [11.4, 5.1], box: [10.6, 4.5, 12.2, 5.7] },
  { ko: '거실', en: 'Living room', type: 'living', at: [6.1, 3.6] },
  { ko: '주방·식당', en: 'Kitchen, dining', type: 'kitchen', at: [5.65, 7.2] },
  { ko: '복도', en: 'Hall', type: 'living', at: [9.5, 5.1] },
  { ko: '발코니', en: 'Balcony', type: 'balcony', at: [6.1, 0.75] },
];

const OPENINGS: readonly (readonly [kind: 'door' | 'window', at: Point, widthM: number, more: Omit<Extract<EditCommand, { type: 'describe-opening' }>, 'type' | 'target'>])[] = [
  ['door', [12.2, 5.1], 0.95, { heightM: 2.1 }], ['door', [10.6, 5.1], 0.9, { heightM: 2.1, swing: null }],
  ['door', [3.8, 4.9], 0.9, { heightM: 2.1 }], ['door', [0.95, 5.7], 0.8, { heightM: 2.1, swing: null }], ['door', [2.75, 5.7], 0.75, { heightM: 2.1 }],
  ['door', [9.1, 4.5], 0.9, { heightM: 2.1 }], ['door', [8.95, 5.7], 0.75, { heightM: 2.1 }], ['door', [10.07, 5.7], 0.85, { heightM: 2.1 }],
  // Windows down to the floor lead to the balcony.
  ['window', [6.1, 1.5], 3.6, { heightM: 2.1, sillHeightM: 0.05 }], ['window', [1.9, 1.5], 2.4, { heightM: 2.1, sillHeightM: 0.05 }], ['window', [10.3, 1.5], 2.4, { heightM: 2.1, sillHeightM: 0.05 }],
  ['window', [1.9, 0], 3, { heightM: 1.2, sillHeightM: 1 }], ['window', [6.1, 0], 4, { heightM: 1.2, sillHeightM: 1 }], ['window', [10.3, 0], 3, { heightM: 1.2, sillHeightM: 1 }],
  ['window', [5.9, 8.7], 1.5, { heightM: 0.9, sillHeightM: 1.2 }], ['window', [10.95, 8.7], 1.8, { heightM: 1.2, sillHeightM: 0.9 }],
];

/** What stands where, and how it is turned. At 0 degrees the back is above. */
const ITEMS: readonly (readonly [model: string, places: readonly Point[], rotationDeg: number])[] = [
  ['bed', [[1.18, 3.3]], 90], ['cabinet', [[3.51, 2.6]], 270], ['wardrobe', [[0.4, 7.5]], 90],
  ['sofa', [[4.35, 3.4]], 90], ['low-table', [[5.7, 3.4]], 90], ['television', [[8.1, 3]], 270], ['plant', [[4.35, 1.99], [7.9, 1.99]], 0], ['floor-lamp', [[4.15, 4.75]], 0],
  ['kitchen', [[6.23, 8.3]], 0], ['fridge', [[4.35, 8.2]], 0], ['dining-table', [[5.7, 6.75]], 0],
  ['single-bed', [[11.55, 3.35]], 0], ['desk', [[9.2, 2.32]], 180], ['wardrobe', [[10.7, 6.12]], 180], ['single-bed', [[11.55, 7.5]], 0], ['desk', [[10.28, 7.88]], 0],
  ['toilet', [[8.1, 8.25], [2.4, 8.25]], 0], ['washbasin', [[7.81, 7.2], [2.21, 7.15]], 90], ['bathtub', [[9.065, 7.75]], 90], ['shower', [[3.29, 8.15]], 0],
  ['cabinet', [[11.4, 4.76]], 180],
];

/** Everything about it is invented, so no value may look as if somebody had measured or chosen it. */
const asInvented = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(asInvented) as T;
  if (value === null || typeof value !== 'object') return value;
  if ('basis' in value && value.basis === 'user') return { ...value, basis: 'assumed', rule: 'invented apartment' };
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'status' ? 'confirmed' : asInvented(v)])) as T;
};

/** Home that was drawn with the same commands the page offers, without a drawing. */
export const apartmentFindings = (): Findings => {
  const findings = blankFindings('example-apartment');
  let session = openSession(findings);
  const now = () => currentPlan(session);
  const run = (command: EditCommand) => { session = change(session, command, '2027-01-01T09:00:00+09:00'); };
  const spaceAt = (p: Point): FloorPlan['spaces'][number] => {
    const found = now().spaces.find((s) => contains([s.outlineM, ...s.holesM ?? []], p));
    if (!found) throw new Error(`No space at ${p.join(', ')}.`);
    return found;
  };
  for (const box of [[0, 1.5, 12.2, 8.7], [0, 0, 12.2, 1.5]] as const) run({ type: 'add-room', outlineM: ring(box), thicknessM: OUTER_M });
  for (const { box } of ROOMS) if (box) run({ type: 'add-room', outlineM: ring(box), thicknessM: INNER_M });
  run({ type: 'split', target: spaceAt([6.1, 3.6]).id, lineM: [[3.9, 5.7], [7.4, 5.7]] });
  run({ type: 'split', target: spaceAt([6.1, 3.6]).id, lineM: [[8.4, 4.6], [8.4, 5.6]] });
  for (const { ko, en, type, at, ceilingM } of ROOMS) run({ type: 'describe', target: spaceAt(at).id, name: { ko, en }, spaceType: type, ceilingHeightM: ceilingM ?? 2.3 });
  for (const [kind, at, widthM, more] of OPENINGS) {
    run({ type: 'add-opening', kind, atM: [at[0], at[1]], widthM });
    run({ type: 'describe-opening', target: now().openings.at(-1)?.id ?? '', ...more });
  }
  for (const [model, places, rotationDeg] of ITEMS) run({ type: 'add-item', model, placesM: places.map(([x, y]) => [x, y]), rotationDeg });
  const lamps = (model: string, at: Point) => {
    const { placesM, rotationDeg } = lampRows(spaceAt(at), catalogueItem(model)?.light?.spacingM ?? 3);
    run({ type: 'add-item', model, placesM: placesM.map(([x, y]) => [x, y]), rotationDeg });
  };
  for (const at of [[1.9, 3.6], [6.1, 3.6], [10.3, 3], [10.85, 7.2]] as const) run({ type: 'add-item', model: 'ceiling-lamp', placesM: [[...at]], rotationDeg: 0 });
  for (const at of [[0.95, 7.2], [2.85, 7.2], [8.5, 7.2], [9.5, 5.1], [11.4, 5.1]] as const) lamps('downlight', at);
  run({ type: 'add-item', model: 'pendant', placesM: [[5.7, 6.75]], rotationDeg: 0 });
  run({ type: 'add-item', model: 'linear-lamp', placesM: [[6.2, 7.7]], rotationDeg: 0 });
  const plan = now();
  return { ...findings, base: { ...asInvented({ ...plan, edits: [] }), level: { ...plan.level, name: { ko: '예시 아파트', en: 'Example apartment' } } } };
};
