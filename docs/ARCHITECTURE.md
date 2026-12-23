# SpaceTwin 아키텍처

상태: STEP 01과 01-B 설계, STEP 02, 03-A, 03-B 구현. "현재 있음"으로 표시한 부분 외에는 아직 구현하지 않았습니다.

01-B에서 CAD 기반 실내 공간 생성을 핵심 기능으로 추가했습니다. 기존 연구 기능(환경 물리, 가상실험, 예측 제어, 노출, HumanTwin 연계, 상호보정)은 그대로 유지합니다. CAD 처리는 [CAD_PIPELINE.md](CAD_PIPELINE.md), 화면 기준은 [DESIGN_GUIDELINES.md](DESIGN_GUIDELINES.md)에 있습니다.

## 1. 플랫폼에서의 위치

```mermaid
flowchart LR
  HT["HumanTwin<br/>현재: FLG qPCR 유전자형 시뮬레이터"]
  ST["SpaceTwin<br/>공간·환경·물리 상태"]
  AWM["Adaptive World Model<br/>현실–가상 상호보정"]
  APP["응용 실증<br/>아토피 생활환경 관리, 학교, 의료기관, 공장"]
  HT -. "제안 규격, 현재 Mock" .-> ST
  ST -. "환경·노출 데이터" .-> HT
  ST --> AWM
  HT -.-> AWM
  AWM --> APP
```

점선은 아직 연결되지 않은 부분입니다. 특정 질환이나 기업에 관한 내용은 응용 계층에만 두고 SpaceTwin 핵심에는 넣지 않습니다.

## 2. 시스템 구성도

```mermaid
flowchart TB
  subgraph Browser["브라우저 (GitHub Pages 정적 사이트)"]
    subgraph UI["src/app · 화면"]
      Pages["메뉴 11개"]
      View3D["3D·2D 보기 (Three.js)"]
      Charts["시계열 (ECharts)"]
    end
    Scene["src/scene · FloorPlan을 2D·3D로 변환"]
    Client["src/runtime · 실험 실행기, 도면 처리 실행기"]
    subgraph CadWorker["Web Worker · 도면"]
      Cad["src/cad · DXF 읽기, 인식, 구역 변환"]
    end
    subgraph Worker["Web Worker · 물리"]
      subgraph Core["src/core · 순수 TypeScript"]
        Schema["schema: 데이터 규격 (현재 있음)"]
        Engine["engine: 열·수분·오염물질"]
        Control["control: 규칙·예측 제어"]
        Exposure["exposure: 개인별 노출"]
        Calib["calibration: 보정·MAE·RMSE"]
      end
    end
    Adapters["src/adapters · 데이터 입력"]
    Store[("IndexedDB<br/>FloorPlan, 실험 설정·결과")]
  end
  subgraph Local["사용자 PC (tools/cad)"]
    Dwg["DWG 원본"] --> Conv["LibreDWG dwg2dxf<br/>별도 프로그램"] --> Dxf["DXF"]
  end
  Files["JSON·CSV 파일"]
  Open["Open-Meteo"]
  subgraph Later["향후 서버 (FastAPI)"]
    Proxy["키 보관 프록시"]
    PG[("PostgreSQL")]
    MQTT["MQTT 브로커"]
  end
  Keyed["기상청·에어코리아·V-World"]

  Pages --> Client
  View3D --> Scene
  Charts --> Client
  Dxf -->|"사용자가 파일 선택"| Client
  Client <-->|"메시지"| CadWorker
  Client <-->|"메시지"| Worker
  Client <--> Store
  Client --> Adapters
  Adapters --> Files
  Adapters -.-> Open
  Adapters -.-> Proxy
  Proxy -.-> Keyed
  Proxy -.-> PG
  Proxy -.-> MQTT
```

의존 방향은 다음과 같으며 거꾸로 가져올 수 없습니다.

```
app → runtime → cad   → core/schema
app → scene, presets  → core/schema
      runtime → core/engine, control, exposure, calibration → core/schema
```

공간 모델과 물리 엔진은 서로를 모릅니다. `cad`와 `scene`은 `FloorPlan`만, 엔진은 `Building`만 받습니다. 둘을 잇는 것은 `cad`의 변환 함수 하나(`deriveBuilding`)입니다. 따라서 도면 없이도 실험할 수 있고, 엔진 없이도 도면을 볼 수 있습니다.

`core`는 DOM, React, 네트워크, 현재 시각을 모릅니다. 별도 tsconfig(DOM 타입 없음)와 ESLint 규칙이 이를 검사합니다.

## 3. 폴더 구조

```
SpaceTwin/
├─ .github/workflows/ci.yml   린트, 테스트, 타입 검사, 빌드
├─ docs/                      설계, 모델, 데이터 규격, 계획
├─ public/                    정적 파일
├─ schemas/                   JSON Schema (npm run schemas로 생성)
├─ src/
│  ├─ core/                   화면과 무관한 계산, 물품 목록(catalogue.ts)
│  │  ├─ schema/              데이터 규격과 검증      현재 있음
│  │  ├─ engine/              물질·열·수분 수지       STEP 04
│  │  ├─ control/             제어 후보와 예측        STEP 07
│  │  ├─ exposure/            개인별 노출             STEP 08
│  │  └─ calibration/         보정과 오차             STEP 10
│  ├─ cad/                    읽기, 펼치기, 정리, 목록 현재 있음
│  │  ├─ dxf/                 스트림 방식 DXF 읽기    현재 있음
│  │  ├─ profile/             레이어·블록 분류 규칙   현재 있음
│  │  ├─ recognize/           벽, 개구부, 공간, 설비  현재 있음
│  │  ├─ edits/               수정 명령, 작업 파일, 다시 불러오기 현재 있음
│  │  └─ derive/              FloorPlan → Building    STEP 03-G
│  ├─ scene/                  FloorPlan → SVG 도형, 재질 평면도와 3D 시점(Three.js) 현재 있음
│  ├─ presets/                예시 공장, 예시 아파트, 빈 평면 현재 있음
│  ├─ runtime/                도면 워커, 파일 열기    현재 있음 (실행기, 저장소는 STEP 04, 06)
│  ├─ adapters/               파일, API, MQTT         STEP 09, 10
│  └─ app/                    메뉴 11개, 화면 틀      현재 있음
│     └─ review/              평면 검토, 수정, 그리기 현재 있음
├─ tests/                     Vitest
├─ tools/                     생성 스크립트
│  └─ cad/                    DWG 변환, 검사, 인식(Node) 현재 있음
├─ references/                원본 CAD, 디자인 자료   Git 제외, PC에만 있음
└─ work/                      변환 결과, 분석 결과    Git 제외, PC에만 있음
```

아직 없는 폴더는 해당 단계에서 만듭니다.

## 4. 실행 흐름

1. 화면이 `ExperimentConfig`를 만들고 검증합니다.
2. 실행기가 설정을 정렬된 JSON으로 바꿔 SHA-256을 구하고 워커에 보냅니다.
3. 워커가 시나리오별로 계산하며 진행 상황과 묶음 결과를 돌려보냅니다.
4. 끝나면 `RunRecord`(설정 해시, 모델 버전, 수지 오차, 시계열)를 저장합니다.

| 방향 | 메시지 |
|---|---|
| 화면 → 워커 | `start`, `pause`, `resume`, `reset`, `setSpeed` |
| 워커 → 화면 | `progress`, `chunk`, `done`, `error` |

모든 메시지에 `runId`를 넣어 초기화 이전의 늦은 응답을 버립니다. 시간배속은 표시 속도만 바꾸고 계산 간격은 바꾸지 않으므로 결과에 영향을 주지 않습니다.

도면 처리도 같은 방식입니다. 화면이 DXF 파일과 프로필을 도면 워커에 보내면, 워커가 진행 상황을 알리며 `FloorPlan` 초안과 원본 선을 돌려보냅니다. 취소하면 워커를 끝냅니다. 사용자의 수정은 명령으로 `FloorPlan.edits`에 쌓이고, 평면은 인식 결과에 명령을 차례로 적용해 만듭니다. 확정하면 `deriveBuilding`이 `Building`과 추정값 목록을 만듭니다.

## 5. 데이터 모드

| 모드 | 입력 | 화면 표기 |
|---|---|---|
| Simulation | 엔진 계산값 | 모의 |
| Experimental Data | 사용자가 불러온 파일 | 출처에 따라 실측 또는 합성 |
| Live IoT | 연결된 센서 | 연결되고 `origin`이 `measured`일 때만 실측 |

연결이 끊기면 마지막 값을 현재 값처럼 보여 주지 않고 공백(`null`)과 끊긴 시각을 표시합니다. 표기는 화면이 아니라 데이터의 `provenance.origin`에서 정합니다.

## 6. 보안과 개인정보

- 정적 사이트의 코드는 모두 공개됩니다. `VITE_*` 변수도 번들에 들어가므로 API 키를 넣지 않습니다.
- 키가 필요한 API(기상청, 에어코리아, V-World)는 서버 프록시가 생긴 뒤 연결합니다. 그 전에는 파일 입력을 씁니다.
- 실측 데이터와 개인 데이터는 저장소에 넣지 않습니다. `data/private/`, `data/measured/`는 `.gitignore`에 있습니다.
- 불러온 파일은 브라우저 안에서만 처리합니다. 규격에 없는 항목이 있으면 거부합니다. 이 검사는 이름 같은 항목의 유입을 막지만 자유 입력란의 내용까지 막지는 못합니다.
- 제어 기능은 명령 데이터를 만드는 데까지만 하며 실제 장치로 보내지 않습니다.
- 원본 CAD, 디자인 참고 자료, 여기서 나온 결과(DXF, `FloorPlan`, 렌더링 이미지)는 저장소에 넣지 않습니다. `references/`, `work/`, CAD 확장자를 `.gitignore`에 두었습니다. `tests/fixtures/`의 합성 DXF만 예외입니다.
- 문서, 테스트, 커밋 메시지에도 실증 시설의 이름, 실명, 치수를 적지 않습니다.
- 배포된 사이트는 도면을 외부로 보내지 않습니다. 사용자가 고른 파일을 브라우저 안에서만 읽습니다.

## 7. 주요 결정

| 결정 | 이유 | 감수하는 점 |
|---|---|---|
| React + TypeScript + Vite | 화면 11개와 3D 상태 관리, 워커와 `/SpaceTwin/` 경로 지원 | HumanTwin과 달리 빌드가 필요 |
| 해시 라우팅(`#/lab`) | GitHub Pages에서 새로고침해도 404가 나지 않음 | 주소에 `#`이 들어감 |
| 메뉴의 이름, 상태, 예정 기능을 `src/app/modules.ts` 한 곳에 둠 | 메뉴, 대시보드, 각 화면의 표시가 서로 어긋나지 않음 | 단계를 마칠 때마다 이 파일을 갱신해야 함 |
| 수정을 값이 아니라 명령으로 저장 | 개정 도면이나 바뀐 규칙에도 같은 수정을 다시 적용할 수 있음 | 도면에 맞지 않게 된 수정을 보관하고 알려야 함 |
| 화면에서는 규격(`core/schema`)의 타입만 사용 | Zod를 첫 화면에서 받지 않음 | 파일을 불러올 때는 검증 코드를 따로 받아야 함 |
| 물품 모양을 윤곽과 종류로 만듦(`core/item-model.ts`) | 도면에서 읽은 물품과 목록에서 고른 물품을 같은 방법으로 그림. 외부 모델의 라이선스가 필요 없음 | 특정 제품의 모양은 나타내지 못함 |
| 엔진 직접 구현 | 재사용할 JavaScript 다중 구역 엔진을 간단한 검색에서는 찾지 못함. CONTAM 엔진은 네이티브 코드 | CONTAM과 비교 검증이 필요 |
| 후진 오일러법 | 유량 수지가 맞으면 시간 간격과 무관하게 농도가 음수가 되지 않음([MODEL.md](MODEL.md)) | 1차 정확도이므로 시간 간격 수렴 시험이 필요 |
| Zod를 규격의 원본으로 사용 | 타입, 실행 중 검증, JSON Schema를 한 곳에서 만듦 | 교차 검증 규칙은 JSON Schema에 표현되지 않음 |
| TypeScript 6.0 고정 | `typescript-eslint` 8.77이 6.1 미만만 지원 | 7.x는 지원이 생긴 뒤 올림 |
| DWG는 로컬에서 DXF로 변환 | 정적 사이트에서 변환 서버를 둘 수 없고, WebAssembly 변환기는 GPL-3.0이라 사이트에 포함하면 배포물의 라이선스가 정해짐 | 사용자가 변환 단계를 한 번 거쳐야 함 |
| DXF 읽기 기능 직접 구현 | 필요한 객체만 스트림으로 읽어 메모리를 줄이고 원본 핸들을 보존 | 지원 객체를 하나씩 추가하고 `ezdxf`로 검산해야 함 |
| `FloorPlan`을 `Building`과 분리 | 벽 두께, 가구, 재질은 물리 계산에 필요 없고, 유량과 열용량은 도면에 없음 | 변환 함수와 두 규격을 함께 관리 |
| 공간 인식은 격자로 찾고 CAD 선에 맞춤 | 격자는 틈에 강하고 CAD 선은 정확함. 시험 결과는 [CAD_PIPELINE.md](CAD_PIPELINE.md) 4절 | 맞출 선이 없는 변은 사용자가 확인 |
| 2D 재질 평면도를 3D 장면에서 출력 | 2D와 3D가 항상 일치 | 벡터 SVG는 따로 생성 |
| Three.js는 재질 평면도에서만 동적으로 불러옴. ECharts는 쓰는 단계에서 추가 | 첫 화면을 가볍게 유지(Three.js 약 140 kB, gzip). 불러오는 동안과 WebGL2가 없을 때는 선 평면도 | 없음 |

## 8. 확장 지점

| 확장 | 바꾸는 곳 |
|---|---|
| 학교, 의료기관, 공장 | `presets/`에 건물 추가. `buildingType`과 `zoneType`은 열린 문자열 |
| 다른 설계사의 도면 | 프로필 파일 추가([CAD_PIPELINE.md](CAD_PIPELINE.md) 5.1절). 코드는 바꾸지 않음 |
| 실외 배치와 입면 | `Site → Building → Level` 상위 구조 추가. `FloorPlan.level`로 연결 |
| IFC 등 다른 형식 | `cad`에 읽기 기능을 추가하고 같은 `FloorPlan`을 출력 |
| 압력 기반 공기 유동 | `opening.flow`에 새 `model` 추가 |
| AI 예측 모델 | `control/`의 예측기 인터페이스 구현 추가. 물리 모델과 같은 조건에서 비교 |
| Human–Space 융합 모델 비교 | 같은 `ExperimentConfig`에 모델별 `RunRecord`를 남겨 비교 |
| 서버 | 실행기와 저장소의 구현 교체. `schemas/`를 FastAPI 쪽 규격으로 사용 |
