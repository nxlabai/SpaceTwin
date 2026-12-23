import type { Label } from './lang.ts';

/** `planned`: nothing works yet. `prototype`: part of it works. `available`: every planned step is done. */
export type ModuleStatus = 'planned' | 'prototype' | 'available';
/** Roadmap step and what it adds. */
export interface Planned extends Label {
  readonly step: string;
}
export interface ModuleInfo {
  readonly id: string;
  readonly name: Label;
  /** Roadmap steps that deliver the menu. */
  readonly step: string;
  readonly status: ModuleStatus;
  readonly purpose: Label;
  /** What works today, wherever it runs. */
  readonly now: readonly Label[];
  readonly next: readonly Planned[];
  /** What a reader must not assume. */
  readonly limit?: Label;
  readonly docs: readonly DocFile[];
}

/** Design documents in `docs/`. They are written in Korean. */
export const DOCS = {
  'CAD_PIPELINE.md': { ko: '실내 CAD 처리 설계와 시험 결과', en: 'Indoor CAD processing: design and test results' },
  'DESIGN_GUIDELINES.md': { ko: '실내 공간 시각화 디자인 기준', en: 'Design guidelines for indoor visualisation' },
  'ARCHITECTURE.md': { ko: '시스템 구성과 주요 결정', en: 'System architecture and main decisions' },
  'DATA_MODEL.md': { ko: '데이터 구조', en: 'Data model' },
  'MODEL.md': { ko: '수학적 모델 설계안', en: 'Mathematical model, draft' },
  'HUMANTWIN_ANALYSIS.md': { ko: 'HumanTwin 분석', en: 'Analysis of HumanTwin' },
  'ROADMAP.md': { ko: '개발 계획', en: 'Roadmap' },
} as const satisfies Readonly<Record<string, Label>>;
export type DocFile = keyof typeof DOCS;

const LIST = [
  {
    id: 'overview', step: '02', status: 'prototype',
    name: { ko: '통합 대시보드', en: 'Overview' },
    purpose: { ko: '평면에서 공간을 고르고 그 공간의 상태를 한 화면에서 봅니다.', en: 'Pick a space on the plan and see its state on one screen.' },
    now: [{ ko: '재질 평면도에서 공간별 면적, 천장고, 바닥 재질 보기', en: 'Area, ceiling height and floor of each space on a plan with materials' }],
    next: [
      { step: '04', ko: '공간별 온도, 습도, 오염물질 계산값', en: 'Calculated temperature, humidity and pollutants for each space' },
      { step: '10', ko: '센서 측정값', en: 'Sensor readings' },
    ],
    docs: [],
  },
  {
    id: 'spatial', step: '03', status: 'prototype',
    name: { ko: '공간 모델링', en: 'Spatial Modeling' },
    purpose: { ko: 'CAD 도면에서 실내 공간을 만들거나 직접 그리고 고칩니다.', en: 'Turn CAD drawings into indoor spaces, or draw them, and edit them.' },
    now: [
      { ko: 'DWG를 DXF로 변환 (PC 명령)', en: 'Convert DWG to DXF (command on your computer)' },
      { ko: 'DXF에서 벽, 문, 창, 가구, 설비, 공간을 인식', en: 'Recognise walls, doors, windows, furniture, equipment and spaces in DXF' },
      { ko: '인식 결과 검토와 수정, 되돌리기', en: 'Review and correct what was recognised, with undo' },
      { ko: '개정 도면에 수정 이어받기', en: 'Carry corrections over to a revised drawing' },
      { ko: '재질, 가구, 그림자가 있는 2D 평면도와 공간 강조', en: '2D plan with materials, furniture and shadows, and emphasis on a space' },
      { ko: '돌려 볼 수 있는 3D 공간과 Isometric 화면', en: '3D view that can be turned, and an isometric view' },
      { ko: '가구, 설비, 조명, 재질 편집', en: 'Edit furniture, equipment, lighting and materials' },
      { ko: '도면 없이 방 그리기, 예시 아파트', en: 'Draw rooms without a drawing, and an example apartment' },
      { ko: '작업을 파일로 저장하고 다시 열기', en: 'Save your work to a file and open it again' },
    ],
    next: [
      { step: '03-G', ko: '물리 구역 변환과 가상 센서 배치', en: 'Physical zones and virtual sensors' },
      { step: '03-H', ko: '브라우저에 저장, PNG, SVG, JSON, GLB 내보내기', en: 'Keep projects in the browser, and export PNG, SVG, JSON and GLB' },
    ],
    docs: ['CAD_PIPELINE.md', 'DESIGN_GUIDELINES.md'],
  },
  {
    id: 'simulation', step: '04, 05', status: 'planned',
    name: { ko: '환경 물리 시뮬레이션', en: 'Environment Simulation' },
    purpose: { ko: '공간별 온도, 습도, PM2.5, PM10, CO₂, TVOC의 변화를 계산합니다.', en: 'Calculate how temperature, humidity, PM2.5, PM10, CO₂ and TVOC change in each space.' },
    now: [],
    next: [
      { step: '04', ko: '열, 수분, 오염물질 수지 계산', en: 'Balances of heat, moisture and pollutants' },
      { step: '04', ko: '매개변수의 값과 근거 표', en: 'Table of parameters and where each comes from' },
      { step: '05', ko: '공간별 히트맵과 공기 이동 화살표', en: 'Heat map by space and arrows for air movement' },
      { step: '05', ko: '장치, 창문, 거주자 표시', en: 'Devices, windows and occupants on the plan' },
    ],
    limit: { ko: '각 구역의 공기가 완전히 섞였다고 가정합니다. 구역 안의 기류를 푸는 CFD가 아닙니다.', en: 'The air in each zone is assumed to be fully mixed. This is not CFD and does not resolve air flow inside a zone.' },
    docs: ['MODEL.md'],
  },
  {
    id: 'iot', step: '10', status: 'planned',
    name: { ko: '환경센서 데이터 관리', en: 'IoT Monitoring' },
    purpose: { ko: '센서 데이터를 불러와 출처와 함께 봅니다.', en: 'Load sensor data and see it together with its origin.' },
    now: [],
    next: [
      { step: '10', ko: '센서 데이터 파일 불러오기', en: 'Load sensor data files' },
      { step: '10', ko: '모의, 예측, 합성, 실측을 구분해 표시', en: 'Mark data as simulated, forecast, synthetic or measured' },
      { step: '10', ko: '연결이 끊긴 구간을 빈칸으로 표시', en: 'Show gaps where the connection was lost' },
    ],
    limit: { ko: '실시간 센서 연결에는 별도 서버가 필요합니다.', en: 'Live sensors need a separate server.' },
    docs: ['DATA_MODEL.md'],
  },
  {
    id: 'lab', step: '06', status: 'planned',
    name: { ko: '가상실험 연구실', en: 'Virtual Experiment Lab' },
    purpose: { ko: '같은 조건에서 여러 시나리오를 계산해 비교합니다.', en: 'Calculate several scenarios under the same conditions and compare them.' },
    now: [],
    next: [
      { step: '06', ko: '시나리오 A와 B 실행', en: 'Run scenarios A and B' },
      { step: '06', ko: '실험 저장, 비교, 같은 결과로 다시 실행', en: 'Save and compare experiments, and repeat them with the same result' },
      { step: '07', ko: '예측 제어를 쓰는 시나리오 C', en: 'Scenario C with predictive control' },
    ],
    docs: ['DATA_MODEL.md'],
  },
  {
    id: 'control', step: '07', status: 'planned',
    name: { ko: '환경 예측 및 제어', en: 'Prediction & Control' },
    purpose: { ko: '앞으로 1~48시간의 변화를 예측하고 제어 방법을 비교합니다.', en: 'Forecast the next 1 to 48 hours and compare ways to control the environment.' },
    now: [],
    next: [
      { step: '07', ko: '1~48시간 예측', en: 'Forecast for 1 to 48 hours' },
      { step: '07', ko: '제어 후보 비교와 에너지 사용량', en: 'Compare control options and their energy use' },
    ],
    limit: { ko: '제어 명령 데이터만 만들며 실제 장치로 보내지 않습니다.', en: 'It only produces command data and never sends it to a real device.' },
    docs: ['MODEL.md'],
  },
  {
    id: 'humantwin', step: '08, 09', status: 'planned',
    name: { ko: 'HumanTwin 연계', en: 'HumanTwin Integration' },
    purpose: { ko: '체류 기록으로 개인별 노출을 계산하고 HumanTwin과 데이터를 주고받습니다.', en: 'Calculate personal exposure from time spent in each space, and exchange data with HumanTwin.' },
    now: [],
    next: [
      { step: '08', ko: '가명별 체류와 누적 노출', en: 'Time in each space and accumulated exposure by pseudonym' },
      { step: '09', ko: '교환 규격과 모의(Mock) 데이터 입출력', en: 'Exchange format, import and export with mock data' },
    ],
    limit: { ko: 'HumanTwin은 현재 유전자형 판정 시뮬레이터이며 개인 건강 데이터를 제공하지 않습니다.', en: 'HumanTwin is currently a genotyping simulator and provides no personal health data.' },
    docs: ['HUMANTWIN_ANALYSIS.md'],
  },
  {
    id: 'world-model', step: '10', status: 'planned',
    name: { ko: '현실–가상 상호보정', en: 'Adaptive World Model' },
    purpose: { ko: '관측값과 계산값의 차이로 모델의 매개변수를 보정합니다.', en: 'Adjust model parameters from the difference between observed and calculated values.' },
    now: [],
    next: [
      { step: '10', ko: '관측값과 계산값 비교', en: 'Compare observed and calculated values' },
      { step: '10', ko: '보정에 쓰지 않은 구간의 MAE와 RMSE', en: 'MAE and RMSE over a period not used for calibration' },
    ],
    limit: { ko: '실측 데이터가 아직 없습니다. 그 전까지의 보정은 합성 데이터로 하는 알고리즘 시험입니다.', en: 'There is no measured data yet. Until then, calibration is only a test of the algorithm on synthetic data.' },
    docs: ['DATA_MODEL.md'],
  },
  {
    id: 'models', step: '04, 11', status: 'planned',
    name: { ko: '수학적 모델 및 연구 근거', en: 'Mathematical Models' },
    purpose: { ko: '계산식, 가정, 매개변수의 근거를 공개합니다.', en: 'Publish the equations, the assumptions and the basis of each parameter.' },
    now: [],
    next: [
      { step: '04', ko: '구현한 계산식과 매개변수 근거 표', en: 'Implemented equations and the basis of each parameter' },
      { step: '11', ko: 'CONTAM과 비교한 결과', en: 'Comparison with CONTAM' },
    ],
    limit: { ko: '지금 있는 문서는 설계안이며 구현하거나 검증하지 않았습니다.', en: 'The present document is a draft. Nothing in it has been implemented or validated.' },
    docs: ['MODEL.md'],
  },
  {
    id: 'validation', step: '11', status: 'planned',
    name: { ko: '실험 데이터 및 검증', en: 'Research & Validation' },
    purpose: { ko: '실험 결과를 내보내고 검증 보고서를 만듭니다.', en: 'Export experiment results and write validation reports.' },
    now: [],
    next: [
      { step: '11', ko: 'CSV, JSON, PNG, SVG 내보내기', en: 'Export CSV, JSON, PNG and SVG' },
      { step: '11', ko: '검증 보고서', en: 'Validation report' },
    ],
    limit: { ko: '실측 데이터로 검증한 결과가 아직 없습니다.', en: 'Nothing has been validated against measured data yet.' },
    docs: ['ROADMAP.md'],
  },
  {
    id: 'docs', step: '11', status: 'prototype',
    name: { ko: '기술 문서', en: 'Documentation' },
    purpose: { ko: '설계 문서를 GitHub에서 엽니다.', en: 'Open the design documents on GitHub. They are in Korean.' },
    now: [{ ko: '설계 문서 보기', en: 'Read the design documents' }],
    next: [{ step: '11', ko: '모델 문서에 검증 결과 추가', en: 'Validation results in the model document' }],
    docs: Object.keys(DOCS) as DocFile[],
  },
] as const satisfies readonly ModuleInfo[];
export type ModuleId = (typeof LIST)[number]['id'];
/** The 11 menus. This is the only place the page reads their status from. */
export const MODULES: readonly (ModuleInfo & { readonly id: ModuleId })[] = LIST;
