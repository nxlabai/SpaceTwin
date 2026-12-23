import type { FloorPlan } from '../core/schema/index.ts';
import type { QUANTITY_UNITS } from '../core/quantities.ts';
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
  readonly planCaption: string;
  readonly planLabel: string;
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
  readonly layer: Readonly<Record<'openings' | 'items' | 'names', string>>;
  readonly legend: Readonly<Record<'door' | 'window' | 'shutter' | 'boundary', string>>;
  readonly zoom: string;
  readonly zoomHint: string;
  readonly spaces: string;
  readonly name: string;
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
    planCaption: '프로그램 시험용으로 만든 가상의 공장입니다. 실제 시설이 아닙니다.',
    planLabel: '예시 공장 1층 평면도',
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
    layer: { openings: '문과 창', items: '가구와 설비', names: '공간 이름' },
    legend: { door: '문', window: '창', shutter: '셔터', boundary: '벽 없이 나눈 경계' },
    zoom: '확대',
    zoomHint: '선택한 공간을 중심으로 확대합니다.',
    spaces: '공간 목록',
    name: '이름',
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
    planCaption: 'An invented factory, made to test the program. It is not a real facility.',
    planLabel: 'Plan of the example factory, level 1',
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
    layer: { openings: 'Doors and windows', items: 'Furniture and equipment', names: 'Space names' },
    legend: { door: 'Door', window: 'Window', shutter: 'Shutter', boundary: 'Boundary without a wall' },
    zoom: 'Zoom',
    zoomHint: 'Zooms in on the selected space.',
    spaces: 'Spaces',
    name: 'Name',
  },
};
