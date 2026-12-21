# 데이터 구조

원본은 `src/core/schema/`의 Zod 정의입니다. TypeScript 타입과 `schemas/*.schema.json`은 여기서 만들어집니다(`npm run schemas`). 규격 버전은 0.1.0입니다.

## 1. 관계

```mermaid
erDiagram
  BUILDING ||--|{ ZONE : "포함"
  BUILDING ||--o{ OPENING : "포함"
  BUILDING ||--o{ SURFACE : "포함"
  BUILDING ||--o{ DEVICE : "포함"
  BUILDING ||--o{ SENSOR : "포함"
  OPENING }o--|{ ZONE : "연결 (한쪽은 실외 가능)"
  SURFACE }o--|{ ZONE : "열전달"
  DEVICE }o--|| ZONE : "설치"
  SENSOR }o--|| ZONE : "설치"
  EXPERIMENT_CONFIG ||--|| BUILDING : "사본 포함"
  EXPERIMENT_CONFIG ||--|{ SCENARIO : "비교"
  EXPERIMENT_CONFIG ||--o{ OCCUPANT : "체류 일정"
  EXPERIMENT_CONFIG ||--o{ RUN_RECORD : "실행"
  RUN_RECORD ||--|| TIME_SERIES : "결과"
  EXPERIMENT_CONFIG ||--o{ CALIBRATION_RECORD : "보정"
  OCCUPANT ||--o{ EXPOSURE_SUMMARY : "계산"
```

실험 설정에 건물 정의를 통째로 넣습니다. 나중에 건물을 고쳐도 과거 실험을 그대로 다시 실행할 수 있습니다.

## 2. 단위

변수 이름 끝에 단위를 붙이고, 시계열은 물리량마다 정해진 단위 하나만 받습니다.

| 물리량 | 단위 |
|---|---|
| 온도 | °C |
| 상대습도 | % |
| 습도비 | kg/kg 건조공기 |
| PM2.5, PM10, TVOC | µg/m³ |
| CO₂ | ppm |
| 유량, CADR | m³/h |
| 시간 | s (실험 시작이 0) |
| 길이, 면적, 부피 | m, m², m³ |

## 3. 구성

| 규격 | 용도 | 주요 규칙 |
|---|---|---|
| `Building` | 구역, 개구부, 벽체, 장치, 센서 | id 중복 금지, 없는 구역 참조 금지, `outdoor`는 예약어 |
| `ExperimentConfig` | 재현에 필요한 모든 입력 | 구역마다 초기조건 1개, 실외 자료가 실험 기간을 모두 포함(점 1개면 일정), PM10 ≥ PM2.5, 매개변수 근거 필수 |
| `Scenario` | 사건과 제어 방식(`none`, `schedule`, `predictive`) | 실험 기간 안에 있어야 함. 구간은 시작 포함, 끝 제외로 해석(엔진이 지킬 약속) |
| `RunRecord` | 결과와 진단값 | 설정 SHA-256, 모델 버전, 수지 오차, 최소 농도 |
| `TimeSeries` | 열 방식 시계열 | 결측은 `null`. 0으로 채우지 않음. 실측이 아닌 값은 물리 범위를 벗어나면 거부 |
| `Occupant` | 가명과 체류 일정 | 체류 구간 겹침 금지 |
| `ExposureSummary` | 구역별 누적 노출 | 노출만 기록. 질병 위험 항목 없음 |
| `CalibrationRecord` | 보정 전후 매개변수와 오차 | 보정 구간과 평가 구간 겹침 금지 |
| `SpaceTwinExport` | HumanTwin으로 보낼 데이터 | 시각 원점과 출처 포함, 체류 기록과 노출의 가명 일치 |
| `HumanTwinRecord` | HumanTwin에서 받을 데이터(제안) | 정의되지 않은 항목 거부 |

면적은 바닥 다각형에서, 부피는 면적과 천장 높이에서 계산합니다. 가구를 뺀 부피처럼 다른 값이 필요하면 `airVolumeM3`로 지정합니다.

## 4. 출처 표시

모든 시계열에 `provenance`가 붙습니다.

| `origin` | 뜻 |
|---|---|
| `simulated` | 엔진 계산값. 모델 버전 필수 |
| `forecast` | 미래 예측값. 모델 버전 필수 |
| `synthetic` | 알고리즘 시험용으로 만든 값 |
| `measured` | 실제 측정값 |

`HumanTwinRecord`는 시계열이 아니므로 `provenance` 대신 `dataClass`(`mock`, `deidentified-research`)로 구분합니다.

보정에는 `measured`와 `synthetic`만 관측값으로 쓸 수 있습니다. `synthetic`이면 화면과 보고서에 "합성 데이터 기반 알고리즘 시험"으로 표시합니다.

## 5. JSON Schema의 범위

`schemas/`의 파일은 다른 시스템이 형식을 확인하는 데 씁니다. 구역 참조, 구간 겹침, PM10 ≥ PM2.5 같은 교차 규칙은 담기지 않으므로 SpaceTwin은 불러올 때 항상 TypeScript 검증을 거칩니다.
