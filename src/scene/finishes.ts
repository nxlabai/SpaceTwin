import type { FloorPlan, Space } from '../core/schema/index.ts';

/** Uses the review page offers. `shaft` and `none` are only ever derived here. */
export type Use =
  | 'office' | 'meeting' | 'lobby' | 'corridor' | 'production' | 'cleanroom' | 'storage' | 'mechanical' | 'restroom' | 'stairs' | 'elevator' | 'rest' | 'exhibition'
  | 'living' | 'bedroom' | 'kitchen' | 'bathroom' | 'entrance' | 'balcony'
  | 'plain' | 'unused';

export const FINISHES = ['tile', 'planks', 'wide-planks', 'terrazzo', 'carpet', 'epoxy', 'seamless', 'concrete', 'dark-epoxy', 'small-tile', 'vinyl', 'highlight', 'bare'] as const;
export type Finish = (typeof FINISHES)[number];

/** What walls can be covered with. Glass is a wall of its own kind, but the user chooses it in the same place. */
export const WALL_FINISHES = ['paint', 'panel', 'concrete', 'wood', 'tile', 'glass'] as const;
export type WallFinish = (typeof WALL_FINISHES)[number];
/** What covers the walls of a room, as seen from inside. Null: each wall shows its own surface. Glass is a wall, not a cover. */
export const roomFinish = ({ wallFinish: chosen }: Pick<FloorPlan['spaces'][number], 'wallFinish'>): Exclude<WallFinish, 'glass'> | null =>
  WALL_FINISHES.find((f): f is Exclude<WallFinish, 'glass'> => f !== 'glass' && f === chosen?.value) ?? null;
/** Drawings hardly ever name it. Without a choice of the user walls are painted white, as in the reference picture. */
export const wallFinish = ({ finish }: Pick<FloorPlan['walls'][number], 'finish'>): WallFinish => WALL_FINISHES.find((f) => f === finish.value) ?? 'paint';

/** Material that stands for a use where the drawing names none. */
const FINISH_OF: Readonly<Record<Use, Finish>> = {
  lobby: 'tile', rest: 'planks', exhibition: 'wide-planks', corridor: 'terrazzo', office: 'carpet', meeting: 'carpet', production: 'epoxy', cleanroom: 'seamless',
  storage: 'concrete', mechanical: 'dark-epoxy', restroom: 'small-tile', stairs: 'highlight', elevator: 'highlight',
  living: 'wide-planks', bedroom: 'planks', kitchen: 'planks', bathroom: 'small-tile', entrance: 'tile', balcony: 'small-tile', plain: 'vinyl', unused: 'bare',
};

/**
 * Words in room names, Korean and English. The first that fits counts, so the order matters: a "materials office" is an
 * office, a "plant store" a store. Names are compared without spaces, because drawings spread short names out.
 */
const USE_OF_NAME: readonly (readonly [Use, RegExp])[] = [
  ['unused', /^((E?PS|TPS|EPS|AD|AV|DS|A\/S|OA|EA|PIT|DUCT|SHAFT|덕트|피트|샤프트)[·/,&]?)+([-#]?\d+)?$/iu],
  ['stairs', /계단|stair/iu],
  ['elevator', /승강기|엘리베이터|리프트|ELEV|E\/V|LIFT/iu],
  ['restroom', /화장실|탈의|샤워|세면|파우더룸|락커|라커|청소도구|toilet|restroom|washroom|changing|shower|locker/iu],
  ['bathroom', /욕실|bathroom/iu],
  ['bedroom', /침실|안방|드레스룸|bedroom|dressing/iu],
  ['living', /거실|living/iu],
  ['balcony', /발코니|베란다|balcony/iu],
  ['cleanroom', /클린룸|크린룸|무진실|cleanroom/iu],
  ['exhibition', /전시|쇼룸|홍보관|갤러리|showroom|exhibition|gallery/iu],
  ['storage', /창고|보관|하역|적재|저장|store(?!y)|storage|warehouse|loading/iu],
  ['office', /사무|업무|관제|제어실|임원|회장|사장|대표|비서|팀|연구실|오피스|office|control|design|purchasing|sales|team/iu],
  ['meeting', /회의|상담|세미나|교육|강의|meeting|conference|seminar|training/iu],
  ['rest', /식당|휴게|휴식|카페|탕비|라운지|수유|모성|주방|대기실|cafe|dining|canteen|lounge|pantry|rest(?!r)|kitchen/iu],
  ['production', /생산|제조|조립|가공|포장|공장|작업|검사|시험|실험|라인|production|assembly|packing|inspection|workshop|laboratory|\blab/iu],
  ['mechanical', /기계|전기|공조|발전|보일러|펌프|물탱크|냉동기|변전|배전|배관|통신|소화|UPS|MDF|서버|mechanical|electrical|pump|boiler|server/iu],
  ['storage', /자재|입고|출고|입하|출하|물류|materials/iu],
  ['corridor', /복도|통로|corridor|passage|hallway/iu],
  ['lobby', /로비|홀|현관|방풍|전실|리셉션|안내|입구|lobby|hall|entrance|reception|vestibule/iu],
];

const isUse = (type: string): type is Use => type in FINISH_OF;

export interface FloorLook {
  readonly use: Use;
  readonly finish: Finish;
  /** `assumed` unless the user chose the use of the room or the plan holds a finish. */
  readonly basis: Space['floorFinish']['basis'];
}

/** Floor of a space. A drawing hardly ever holds finishes, so most are chosen by use, and the use by the name of the room. */
export const floorLook = (space: Pick<Space, 'name' | 'spaceType' | 'floorFinish' | 'number' | 'sourceRef' | 'status'>): FloorLook => {
  const chosen = isUse(space.spaceType) ? space.spaceType : null;
  const name = `${space.name.ko.replace(/\s+/gu, '')}`;
  // Spaces without a tag got their name from their number: nobody knows what they are.
  const nameless = space.sourceRef === undefined && space.number === undefined && space.status === 'auto';
  const use = chosen ?? (nameless ? 'unused' : USE_OF_NAME.find(([, words]) => words.test(name))?.[0] ?? USE_OF_NAME.find(([, words]) => words.test(space.name.en ?? ''))?.[0] ?? 'plain');
  const given = FINISHES.find((f) => f === space.floorFinish.value);
  if (given) return { use, finish: given, basis: space.floorFinish.basis };
  return { use, finish: FINISH_OF[use], basis: 'assumed' };
};

/** Looks of all spaces by id. */
export const floorLooks = (plan: FloorPlan): Map<string, FloorLook> => new Map(plan.spaces.map((s) => [s.id, floorLook(s)]));
