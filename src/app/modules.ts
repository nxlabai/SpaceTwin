/** The 11 menus and the roadmap step that delivers each. Status here is the only place the page reads it from. */
export type ModuleStatus = 'planned' | 'prototype' | 'available';
export interface ModuleInfo {
  readonly id: string;
  readonly name: { readonly ko: string; readonly en: string };
  readonly step: string;
  readonly status: ModuleStatus;
}

export const MODULES: readonly ModuleInfo[] = [
  { id: 'overview', name: { ko: '통합 대시보드', en: 'Overview' }, step: '02', status: 'planned' },
  { id: 'spatial', name: { ko: '공간 모델링', en: 'Spatial Modeling' }, step: '03', status: 'planned' },
  { id: 'simulation', name: { ko: '환경 물리 시뮬레이션', en: 'Environment Simulation' }, step: '04, 05', status: 'planned' },
  { id: 'iot', name: { ko: '환경센서 데이터 관리', en: 'IoT Monitoring' }, step: '10', status: 'planned' },
  { id: 'lab', name: { ko: '가상실험 연구실', en: 'Virtual Experiment Lab' }, step: '06', status: 'planned' },
  { id: 'control', name: { ko: '환경 예측 및 제어', en: 'Prediction & Control' }, step: '07', status: 'planned' },
  { id: 'humantwin', name: { ko: 'HumanTwin 연계', en: 'HumanTwin Integration' }, step: '08, 09', status: 'planned' },
  { id: 'world-model', name: { ko: '현실–가상 상호보정', en: 'Adaptive World Model' }, step: '10', status: 'planned' },
  { id: 'models', name: { ko: '수학적 모델 및 연구 근거', en: 'Mathematical Models' }, step: '04, 11', status: 'planned' },
  { id: 'validation', name: { ko: '실험 데이터 및 검증', en: 'Research & Validation' }, step: '11', status: 'planned' },
  { id: 'docs', name: { ko: '기술 문서', en: 'Documentation' }, step: '11', status: 'planned' },
];
