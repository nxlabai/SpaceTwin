import type { FloorPlan } from '../core/schema/index.ts';
import type { QUANTITY_UNITS } from '../core/quantities.ts';
import type { Preset } from '../presets/index.ts';
import type { Finish, WallFinish } from '../scene/finishes.ts';
import type { Lang } from './lang.ts';
import type { ModuleStatus } from './modules.ts';

type Basis = FloorPlan['spaces'][number]['ceilingHeightM']['basis'];
type ElementStatus = FloorPlan['spaces'][number]['status'];
/** Quantities on the dashboard. Humidity ratio is an internal variable of the model. */
export const SHOWN_QUANTITIES = ['temperature', 'relativeHumidity', 'pm25', 'pm10', 'co2', 'tvoc'] as const satisfies readonly (keyof typeof QUANTITY_UNITS)[];

interface Text {
  readonly tagline: string;
  readonly notice: string;
  readonly researchOnly: string;
  readonly menu: string;
  readonly skip: string;
  readonly switchTo: string;
  readonly source: string;
  readonly humanTwin: string;
  readonly status: Readonly<Record<ModuleStatus, string>>;
  readonly statusHeading: string;
  readonly now: string;
  readonly next: string;
  readonly limit: string;
  readonly documents: string;
  readonly newTab: string;
  readonly missingTitle: string;
  readonly missing: string;
  readonly toOverview: string;
  readonly planCaption: Readonly<Record<Preset, string>>;
  readonly planLabel: Readonly<Record<Preset, string>>;
  readonly pickSpace: string;
  readonly area: string;
  readonly ceiling: string;
  readonly basis: Readonly<Record<Basis, string>>;
  readonly checked: Readonly<Record<ElementStatus, string>>;
  readonly spaceId: string;
  readonly recognition: string;
  readonly itemsInside: string;
  readonly count: (n: number) => string;
  readonly environment: string;
  readonly noValue: string;
  readonly noValueYet: string;
  readonly quantity: Readonly<Record<(typeof SHOWN_QUANTITIES)[number], string>>;
  readonly layers: string;
  readonly layer: Readonly<Record<'openings' | 'items' | 'lamps' | 'names', string>>;
  readonly legend: Readonly<Record<'door' | 'window' | 'shutter' | 'boundary', string>>;
  readonly zoom: string;
  readonly name: string;
  readonly view: string;
  readonly picture: string;
  readonly emphasis: string;
  readonly noPicture: string;
  readonly space: string;
  /** Texts of the view from the side. */
  readonly aside: {
    readonly label: (name: string) => string;
    readonly making: string;
    readonly keys: string;
    readonly stand: string;
    readonly isometric: string;
    readonly perspective: string;
    readonly left: string;
    readonly right: string;
    readonly whole: string;
    readonly spin: string;
    readonly stop: string;
    readonly pace: (fps: string, width: number, height: number) => string;
    readonly tilt: string;
    readonly cut: string;
    readonly uncut: string;
  };
  readonly floor: string;
  readonly finish: Readonly<Record<Finish, string>>;
  readonly wallFinish: Readonly<Record<WallFinish, string>>;
  readonly walls: string;
  readonly finishNote: string;
  /** For plans without a drawing. */
  readonly finishNoteOwn: string;
}

export const TEXT: Readonly<Record<Lang, Text>> = {
  ko: {
    tagline: '실내 공간의 열, 수분, 오염물질 변화를 계산하는 환경 디지털트윈 연구 플랫폼',
    notice: '개발 초기 단계입니다. 아직 사용할 수 있는 시뮬레이션 기능이 없습니다.',
    researchOnly: '연구용이며 진단이나 치료 판단에 사용할 수 없습니다.',
    menu: '메뉴',
    skip: '본문으로 이동',
    switchTo: 'English',
    source: 'GitHub 저장소',
    humanTwin: 'HumanTwin 열기',
    status: { planned: '개발 예정', prototype: '연구용 프로토타입', available: '사용 가능' },
    statusHeading: '메뉴별 개발 상태',
    now: '지금 되는 것',
    next: '앞으로 추가할 것',
    limit: '알아둘 점',
    documents: '관련 문서',
    newTab: '새 탭에서 열림',
    missingTitle: '없는 주소입니다',
    missing: '주소가 바뀌었거나 잘못 입력되었습니다. 메뉴에서 다시 골라 주세요.',
    toOverview: '통합 대시보드로 이동',
    planCaption: { factory: '프로그램 시험용으로 만든 가상의 공장입니다. 실제 시설이 아닙니다.', apartment: '도면 없이 그린 가상의 아파트입니다. 실제 세대가 아니며, 크기와 높이는 모두 지어낸 값입니다.', blank: '' },
    planLabel: { factory: '예시 공장 1층 평면도', apartment: '예시 아파트 평면도', blank: '새 평면' },
    pickSpace: '공간 선택',
    area: '바닥 면적',
    ceiling: '천장고',
    basis: { cad: '도면', user: '입력', assumed: '추정' },
    checked: { auto: '자동 인식, 확인 전', confirmed: '확인함', edited: '수정함', rejected: '제외함' },
    spaceId: '공간 ID',
    recognition: '인식 상태',
    itemsInside: '가구와 설비',
    count: (n) => `${String(n)}개`,
    environment: '환경 상태',
    noValue: '값 없음',
    noValueYet: '계산 엔진을 만드는 STEP 04부터 선택한 공간의 값이 표시됩니다.',
    quantity: { temperature: '온도', relativeHumidity: '상대습도', pm25: 'PM2.5', pm10: 'PM10', co2: 'CO₂', tvoc: 'TVOC' },
    layers: '표시할 항목',
    layer: { openings: '문과 창', items: '가구와 설비', lamps: '조명', names: '이름' },
    legend: { door: '문', window: '창', shutter: '셔터', boundary: '벽 없이 나눈 경계' },
    zoom: '확대',
    name: '이름',
    view: '보기',
    picture: '재질 평면도',
    emphasis: '선택한 공간 강조',
    noPicture: '이 브라우저에서는 재질 평면도와 3D 공간을 그릴 수 없어 선으로 보여 줍니다.',
    space: '3D 공간',
    aside: {
      label: (name) => `${name}, 3D`,
      making: '3D 공간을 만드는 중입니다.',
      keys: '끌면 돌아가고, Shift를 누르고 끌면 움직이고, Ctrl을 누르고 휠을 돌리면 확대합니다. 공간 이름이나 물건을 누르면 선택됩니다. 터치: 한 손가락으로 돌리고 두 손가락으로 움직이거나 확대합니다. 키보드: 방향키로 돌리기, Shift와 방향키로 이동, + −로 확대, Esc로 선택 취소. 고른 물품은 R로 돌리고 Delete로 삭제합니다.',
      stand: '시점', isometric: 'Isometric', perspective: '원근', left: '왼쪽으로 45°', right: '오른쪽으로 45°', whole: '전체 보기', spin: '한 바퀴 돌려 보기', stop: '멈추기',
      pace: (fps, width, height) => `한 바퀴 도는 동안 1초에 평균 ${fps}장을 그렸습니다(${String(width)}×${String(height)} 픽셀).`,
      tilt: '내려다보는 각도', cut: '벽을 자르는 높이', uncut: '2.7 m (최대)',
    },
    floor: '바닥 재질',
    finish: {
      tile: '타일', planks: '원목 마루', 'wide-planks': '넓은 원목 마루', terrazzo: '테라조', carpet: '카펫 타일', epoxy: '에폭시', seamless: '무이음 도장', concrete: '콘크리트',
      'dark-epoxy': '짙은 에폭시', 'small-tile': '소형 타일', vinyl: '비닐 바닥재', highlight: '계단과 승강기 표시색', bare: '용도 모름',
    },
    wallFinish: { paint: '도장(흰색)', panel: '금속 패널', concrete: '노출 콘크리트', wood: '목재', tile: '타일', glass: '유리벽' },
    walls: '벽',
    finishNoteOwn: '직접 고르지 않은 재질은 공간의 용도로 추정했습니다. 물품의 크기와 높이도 직접 입력하지 않았으면 추정입니다.',
    finishNote: '직접 고르지 않은 재질은 공간 이름과 용도로 추정했습니다. 도면에 있던 가구와 설비의 윤곽은 도면에서 읽었고, 높이는 직접 입력하지 않았으면 추정입니다.',
  },
  en: {
    tagline: 'A research platform for environmental digital twins: heat, moisture and pollutants in indoor spaces',
    notice: 'Early development. No simulation feature is available yet.',
    researchOnly: 'For research only. Not for diagnosis or treatment decisions.',
    menu: 'Menu',
    skip: 'Skip to content',
    switchTo: '한국어',
    source: 'GitHub repository',
    humanTwin: 'Open HumanTwin',
    status: { planned: 'Planned', prototype: 'Research prototype', available: 'Available' },
    statusHeading: 'Development status by menu',
    now: 'Works today',
    next: 'Still to come',
    limit: 'Good to know',
    documents: 'Related documents',
    newTab: 'opens in a new tab',
    missingTitle: 'There is no page at this address',
    missing: 'The address has changed or was mistyped. Please choose a page from the menu.',
    toOverview: 'Go to the overview',
    planCaption: { factory: 'An invented factory, made to test the program. It is not a real facility.', apartment: 'An invented apartment, drawn without a drawing. It is no real home, and all sizes and heights are made up.', blank: '' },
    planLabel: { factory: 'Plan of the example factory, level 1', apartment: 'Plan of the example apartment', blank: 'New plan' },
    pickSpace: 'Space',
    area: 'Floor area',
    ceiling: 'Ceiling height',
    basis: { cad: 'from drawing', user: 'entered', assumed: 'estimate' },
    checked: { auto: 'Recognised, not checked', confirmed: 'Confirmed', edited: 'Edited', rejected: 'Excluded' },
    spaceId: 'Space ID',
    recognition: 'Recognition',
    itemsInside: 'Furniture and equipment',
    count: String,
    environment: 'Environment',
    noValue: 'No value',
    noValueYet: 'Values for the selected space will appear from STEP 04, which adds the calculation engine.',
    quantity: { temperature: 'Temperature', relativeHumidity: 'Relative humidity', pm25: 'PM2.5', pm10: 'PM10', co2: 'CO₂', tvoc: 'TVOC' },
    layers: 'Show',
    layer: { openings: 'Doors and windows', items: 'Furniture and equipment', lamps: 'Lamps', names: 'Names' },
    legend: { door: 'Door', window: 'Window', shutter: 'Shutter', boundary: 'Boundary without a wall' },
    zoom: 'Zoom',
    name: 'Name',
    view: 'View',
    picture: 'Plan with materials',
    emphasis: 'Emphasise the selected space',
    noPicture: 'This browser cannot draw the plan with materials or the 3D space, so the plan is shown as lines.',
    space: '3D space',
    aside: {
      label: (name) => `${name}, 3D`,
      making: 'Making the 3D space.',
      keys: 'Drag to turn, hold Shift and drag to move, hold Ctrl and turn the wheel to zoom. Click the name of a space or a thing to select it. Touch: turn with one finger, move or zoom with two. Keyboard: arrows turn, Shift with arrows moves, + − zoom, Esc clears the selection. R turns what is picked by 90°, Delete removes it.',
      stand: 'Viewpoint', isometric: 'Isometric', perspective: 'Perspective', left: '45° left', right: '45° right', whole: 'Show all', spin: 'Turn once around', stop: 'Stop',
      pace: (fps, width, height) => `Drew ${fps} pictures per second on average while turning (${String(width)}×${String(height)} pixels).`,
      tilt: 'Angle from above', cut: 'Walls cut at', uncut: '2.7 m (highest)',
    },
    floor: 'Floor',
    finish: {
      tile: 'Tiles', planks: 'Wooden floor', 'wide-planks': 'Wide wooden boards', terrazzo: 'Terrazzo', carpet: 'Carpet tiles', epoxy: 'Epoxy', seamless: 'Seamless coating', concrete: 'Concrete',
      'dark-epoxy': 'Dark epoxy', 'small-tile': 'Small tiles', vinyl: 'Vinyl', highlight: 'Colour for stairs and lifts', bare: 'Use unknown',
    },
    wallFinish: { paint: 'White paint', panel: 'Metal panels', concrete: 'Bare concrete', wood: 'Wood', tile: 'Tiles', glass: 'Glass wall' },
    walls: 'Walls',
    finishNoteOwn: 'Surfaces you did not choose are estimated from the use of each space. Sizes and heights of things are estimates as well unless you entered them.',
    finishNote: 'Surfaces you did not choose are estimated from the name and use of each space. Outlines of furniture and equipment in the drawing come from there; their heights are estimates unless you entered them.',
  },
};
