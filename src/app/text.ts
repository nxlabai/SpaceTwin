import type { ModuleStatus } from './modules.ts';

export type Lang = 'ko' | 'en';

interface Text {
  readonly tagline: string;
  readonly notice: string;
  readonly modules: string;
  readonly step: string;
  readonly status: Readonly<Record<ModuleStatus, string>>;
  readonly source: string;
  readonly humanTwin: string;
  readonly switchTo: string;
}

export const TEXT: Readonly<Record<Lang, Text>> = {
  ko: {
    tagline: '실내 공간의 열, 수분, 오염물질 변화를 계산하는 환경 디지털트윈 연구 플랫폼',
    notice: '개발 초기 단계입니다. 아직 사용할 수 있는 시뮬레이션 기능이 없습니다.',
    modules: '구성 메뉴와 개발 상태',
    step: '단계',
    status: { planned: '개발 예정', prototype: '연구용 프로토타입', available: '사용 가능' },
    source: 'GitHub 저장소',
    humanTwin: 'HumanTwin 열기',
    switchTo: 'English',
  },
  en: {
    tagline: 'A research platform for environmental digital twins: heat, moisture and pollutants in indoor spaces',
    notice: 'Early development. No simulation feature is available yet.',
    modules: 'Modules and development status',
    step: 'Step',
    status: { planned: 'Planned', prototype: 'Research prototype', available: 'Available' },
    source: 'GitHub repository',
    humanTwin: 'Open HumanTwin',
    switchTo: '한국어',
  },
};
