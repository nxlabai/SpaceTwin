# 데이터 구조

원본은 `src/core/schema/`의 Zod 정의입니다. TypeScript 타입과 `schemas/*.schema.json`은 여기서 만들어집니다(`npm run schemas`). 규격 버전은 0.5.0이며 이전 파일도 읽습니다. 다만 수정 기록(`edits`)이 있는 0.2.0 평면은 읽지 못합니다.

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

## 6. FloorPlan

CAD에서 만들거나 사용자가 직접 그린 한 층의 공간 모델입니다. 화면은 `FloorPlan`을, 물리 엔진은 여기서 변환한 `Building`을 씁니다.

```mermaid
erDiagram
  FLOOR_PLAN ||--o| CAD_SOURCE : "출처 (직접 그리면 없음)"
  FLOOR_PLAN ||--|{ SPACE : "포함"
  FLOOR_PLAN ||--o{ WALL : "포함"
  FLOOR_PLAN ||--o{ COLUMN : "포함"
  FLOOR_PLAN ||--o{ PLAN_OPENING : "포함"
  FLOOR_PLAN ||--o{ VIRTUAL_BOUNDARY : "포함"
  FLOOR_PLAN ||--o{ ITEM : "가구, 위생기구, 설비, 조명"
  FLOOR_PLAN ||--o{ PLAN_SENSOR : "가상 센서"
  FLOOR_PLAN ||--o{ EDIT : "수정 기록"
  PLAN_OPENING }o--|| WALL : "벽 안"
  PLAN_OPENING }o--|{ SPACE : "연결"
  VIRTUAL_BOUNDARY }o--|{ SPACE : "나눔"
  ITEM }o--|| SPACE : "놓임"
  SPACE ||--o| ZONE : "같은 ID"
```

### 6.1 값의 근거

도면에서 읽은 값과 추정값이 섞이지 않도록, 불확실할 수 있는 값은 모두 근거와 함께 저장합니다.

```ts
type Sourced<T> =
  /** 삽입 블록부터 객체까지의 핸들 경로 */
  | { basis: 'cad'; value: T; sourceRef: string[] }
  | { basis: 'user'; value: T }
  /** 추정에 쓴 규칙 */
  | { basis: 'assumed'; value: T; rule: string };
```

| 값 | 기본 근거 |
|---|---|
| 벽 두께 | `cad` |
| 천장고, 개구부 높이 | 글자가 있으면 `cad`, 없으면 `assumed` |
| 바닥, 벽 재질 | 마감 정보가 없으면 `assumed` |
| 가구와 설비의 높이, 조명, 열관류율, 유량 | `assumed`, 입력하면 `user` |

출처가 없는 `cad` 값과 규칙이 없는 `assumed` 값은 검증에서 거부합니다. 좌표에는 근거를 따로 붙이지 않고, 요소의 `sourceRef`와 `status`로 구분합니다. 화면과 내보낸 파일은 `assumed` 값을 반드시 "추정"으로 표시합니다.

### 6.2 주요 항목

| 항목 | 내용 | 주요 규칙 |
|---|---|---|
| `source` | 형식, 원본 SHA-256, 변환기, 프로필 ID | 파일명은 저장하지 않음. `transform`과 함께 있거나 함께 없음 |
| `transform` | 축척, 원점, 회전 | `평면 좌표(m) = R(회전) × (CAD 좌표 × 축척 − 원점)`. 역변환 오차 0.01 mm 이하 |
| `level` | 층 ID, 이름, 바닥 높이 | 향후 여러 층과 실외 연결에 사용 |
| `spaces` | ID, 실번호, 실명, 용도, 경계와 구멍, 도면 표기 면적, 천장고, 바닥 재질, 방 안쪽의 벽 마감(고른 경우만) | 경계가 스스로 꼬이거나 서로 겹치지 않음(둘레 × 1 mm까지 허용, `rejected`는 제외). 순면적은 저장하지 않고 경계에서 계산 |
| `walls` | 중심선, 두께, 높이, 종류 | 두께 > 0 |
| `columns` | 단면, 높이 | 공간 순면적에서 뺄지 여부를 표시 |
| `openings` | 문, 창, 셔터, 개방. 양쪽 끝점, 높이, 문턱 높이, 열림 방향 | 벽 하나와 공간 둘(한쪽은 실외 가능). 폭은 끝점 사이 거리 |
| `virtualBoundaries` | 개방형 공간을 나누는 선 | 물리 변환에서 큰 공기 교환이 있는 개구부가 됨 |
| `items` | 분류, 모델, 위치, 회전, 크기, 이름(시설물 라벨), 조명의 광속과 색온도 | 같은 CAD 블록은 같은 `definitionId` |
| `shapes` | `definitionId`마다 위에서 본 윤곽(`bodies`)과 그 안의 부분(`cellsM`) | 도면에 그려진 선에서 읽음. 한 번만 저장하고 배치마다 되풀이하지 않음. 높이는 없음 |
| `sensors` | 위치, 물리량, 설치 높이 | `Building.sensors`로 그대로 전달 |
| `edits` | 시각, 명령, 만든 요소의 ID와 위치, 지운 ID | 다시 불러올 때 같은 순서로 재적용([CAD_PIPELINE.md](CAD_PIPELINE.md) 7절) |

모든 요소에 `status`(`auto`, `confirmed`, `edited`, `rejected`)가 있습니다. 실명은 `ko`가 필수이고, `en`이 없으면 화면에 `ko`를 표시합니다. 도면에 영어 실명이 없는 경우가 많기 때문입니다.

### 6.3 공간 ID

원본 도면, 2D·3D 화면, 물리 구역이 같은 ID를 씁니다.

- 실번호가 있으면 `L01-A101`처럼 `층-실번호`, 없으면 `L01-S001`처럼 만듭니다.
- 실명은 겹칠 수 있고 개정 때 바뀌므로 ID에 쓰지 않습니다.
- 한 번 정한 ID는 실번호가 바뀌어도 유지하고, 지운 ID는 다시 쓰지 않습니다. `edits`에 삭제로 남은 ID를 다시 쓰면 검증에서 거부합니다.
- 모든 `Zone.id`는 어떤 `Space.id`와 같습니다. 작은 방을 묶어 한 구역으로 계산하면 대표 공간의 ID를 쓰고, 나머지 공간은 `zoneId`로 대표 공간을 가리킵니다.
- GLB 노드, SVG 요소, 시계열의 `zoneId`에도 같은 ID를 씁니다.

### 6.4 Building으로 변환 (STEP 03-G)

| `FloorPlan` | `Building` | 도면에 없어 채워야 하는 값 |
|---|---|---|
| 공간의 경계와 천장고 | `zones` | `heatCapacityJPerK` |
| 문, 창, 가상 경계 | `openings` | 유량, 열림 비율 |
| 벽과 창의 면적, 양쪽 공간 | `surfaces` | `uValueWPerM2K` |
| 환기, 공조 장치 | `devices` | 용량, 효율 |
| 센서 | `sensors` | 없음 |

변환 함수는 `Building`과 함께 채운 값의 목록을 돌려줍니다. 이 목록은 `ExperimentConfig.parameters`에 `basis: 'assumed'`로 들어가 결과 화면에 표시됩니다.

### 6.5 0.2.0에서 바뀐 기존 규격

모두 추가이므로 0.1.0 파일도 읽을 수 있습니다. 다만 경계가 스스로 꼬인 구역은 이제 거부합니다. 신발끈 공식의 면적이 실제와 다르기 때문입니다.

| 변경 | 이유 |
|---|---|
| `Zone.holesM` | 가운데에 다른 방이 있는 공간의 면적이 실제보다 커짐 |
| `opening.kind`에 `open` | 가상 경계를 문이나 누기로 기록하지 않기 위함 |
| `Zone.levelId` | 여러 층 |
| 구역 150개 건물의 시험 | 첫 실증 대상의 규모 |

### 6.6 0.3.0에서 바뀐 수정 기록

0.2.0의 수정 기록은 바뀐 값을 적었습니다. 0.3.0은 사용자가 한 일을 명령으로 적습니다. 도면을 다시 읽으면 값은 달라져도 "이 선으로 나눈다"는 뜻은 그대로 적용할 수 있기 때문입니다. 0.2.0에는 수정 기능이 없었으므로 옮길 기록은 없습니다.

| 명령 | 하는 일 |
|---|---|
| `status`, `describe` | 확인·제외, 실번호·실명·용도·천장고 |
| `split`, `merge`, `group`, `ungroup` | 공간 나누기, 합치기, 한 구역으로 묶기, 풀기 |
| `fit`, `add-space` | 설계자 경계에 맞추기, 윤곽으로 공간 추가 |
| `add-wall`, `remove-wall`, `add-opening`, `remove-opening` | 벽과 개구부 |
| `classify` | 같은 블록 전체의 분류 |
| `dismiss` | 확인할 곳을 이대로 두기 |

작업 파일(`*.spacetwin.json`)의 규격은 `src/cad/edits/project-file.ts`에 있습니다. 다른 시스템과 주고받는 규격이 아니므로 `schemas/`에는 넣지 않습니다.

### 6.7 0.4.0에서 추가한 윤곽

`shapes`는 선택 항목이므로 0.3.0 파일도 그대로 읽습니다. 윤곽이 없는 물품은 폭과 깊이로 만든 단순한 모양으로 그립니다. 좌표는 물품의 가운데가 원점이고 x축이 폭 방향입니다. 뒤집힌 블록은 되돌린 모양으로 저장하고 `items[].mirrored`로 뒤집습니다.

가구와 위생기구의 추정 높이는 윤곽으로 고른 종류에서 나옵니다(`rule: "usual height: table"`). 설비는 프로필의 `itemHeightM`을 씁니다.

### 6.8 0.5.0에서 추가한 편집

모두 추가이므로 0.4.0 파일도 그대로 읽습니다. 0.4.0 프로그램은 0.5.0 파일을 읽지 못합니다.

| 항목 | 뜻 |
|---|---|
| `spaces[].wallFinish` | 방 안쪽에서 보이는 벽 마감. 없으면 벽마다 정한 마감(`walls[].finish`)이 보임 |
| `items[].name` | 사용자가 붙인 이름. 평면과 3D에 라벨로 표시 |
| `items[].light` | 조명의 광속(lm)과 색온도(K). 물품 목록의 대표값은 `assumed`, 입력하면 `user` |

| 명령 | 하는 일 |
|---|---|
| `add-room` | 윤곽을 벽의 중심선으로 보고 벽과 공간을 만듦. 이미 있는 벽은 다시 만들지 않고 함께 씀 |
| `describe-opening` | 문과 창의 높이, 창대 높이, 여는 방향 |
| `finish` | 바닥 재질이나 벽 마감. `part: 'walls'`이면 방 안쪽의 벽만. `null`이면 용도에 맞춘 추정으로 돌아감 |
| `add-item`, `copy-item`, `edit-item`, `remove-item` | 물품과 조명의 추가, 복사, 이동·회전·크기·이름·밝기 변경, 삭제 |
| `block-height` | 같은 블록으로 그린 물품 모두의 높이 |

- 도면에서 읽은 물품은 지워도 자료에서 없애지 않고 `rejected`로 남깁니다. 직접 놓은 물품은 없앱니다.
- 도면에서 읽은 물품의 높이를 입력하면 그 물품만 `user`가 됩니다. 나머지는 추정으로 남습니다.
- 물품 목록(`src/core/catalogue.ts`)의 크기와 밝기는 흔한 값으로 정한 추정입니다. 특정 제품의 자료가 아닙니다.
