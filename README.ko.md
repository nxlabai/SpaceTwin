# SpaceTwin

English: [README.md](README.md)

실내 공간의 온도, 습도, 오염물질 변화를 수학적으로 계산하고 가상실험으로 비교하기 위한 환경 디지털트윈 연구 플랫폼입니다.

> **개발 초기 단계입니다.** 데이터 규격과 CAD 도면 읽기 도구가 있으며 시뮬레이션 기능은 아직 없습니다. 연구용이며 진단이나 치료 판단에 사용할 수 없습니다.

## 현재 있는 것

- 평면, 건물, 실험, 결과, 보정, HumanTwin 교환 데이터의 규격과 검증 (`src/core/schema`)
- DXF 도면 읽기와 레이어·블록 목록 (`src/cad`), DWG 변환 명령 (`tools/cad`, LibreDWG 별도 설치)
- DXF 평면도의 벽, 공간과 면적, 문, 창, 가구, 설비 인식 (`src/cad/recognize`). 합성 평면과 실제 도면 1개로 시험함
- 다른 시스템을 위한 JSON Schema (`schemas/`)
- 재질, 가구, 그림자가 있는 2D 평면도와 돌려 볼 수 있는 3D 공간, Isometric 화면 (`src/scene`). 재질과 높이는 추정으로 표시함
- 메뉴 11개의 화면 틀과 대시보드 (한국어, 영어). 처음에는 가상의 공장 평면을 보여 줌
- 가구, 설비, 조명, 재질을 고치고 도면 없이 방을 그리는 기능. 예시 아파트와 빈 평면에서 시작할 수 있음 (`src/core/catalogue.ts`, `src/presets`)
- 브라우저에서 DXF를 열어 인식 결과를 검토하고 고치는 화면. 수정은 파일로 저장하고 개정 도면에 이어받을 수 있음 (`src/app/review`, `src/cad/edits`)

## 문서

- [HumanTwin 분석](docs/HUMANTWIN_ANALYSIS.md)
- [아키텍처](docs/ARCHITECTURE.md): 시스템 구성도, 폴더 구조, 주요 결정
- [데이터 구조](docs/DATA_MODEL.md)
- [실내 CAD 처리 설계](docs/CAD_PIPELINE.md)
- [공간 시각화 디자인 기준](docs/DESIGN_GUIDELINES.md)
- [수학적 모델 설계](docs/MODEL.md)
- [개발 계획](docs/ROADMAP.md)

## 실행

Node.js 22.18 이상이 필요합니다.

```bash
npm install
npm run dev            # 개발 서버
npm run test:coverage  # 테스트
npm run lint
npm run build          # 타입 검사와 빌드
npm run schemas        # JSON Schema 다시 생성
npm run example        # 화면의 예시 평면 다시 생성
npm run check:picture  # 색, 벽 위치, 기준 화면과의 차이 검사 (Chrome 필요)
```

CAD 명령의 설치와 사용 방법은 [실내 CAD 처리 설계](docs/CAD_PIPELINE.md) 3절과 5.4절에 있습니다.

## 데이터 원칙

- 모든 시계열에 출처(모의, 예측, 합성, 실측)를 표시합니다.
- API 키, 실측 데이터, 개인정보, 원본 CAD와 디자인 자료를 이 저장소에 넣지 않습니다.

관련 프로젝트: [HumanTwin](https://github.com/nxlabai/HumanTwin)
