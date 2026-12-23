# SpaceTwin

한국어: [README.ko.md](README.ko.md)

A research platform for environmental digital twins. It is being built to compute temperature, humidity and pollutant changes in indoor spaces and to compare virtual experiments.

> **Early development.** Only the data contracts and the design exist; there is no simulation feature yet. For research use. Not for diagnosis or treatment decisions.

## What exists now

- Schemas and validation for buildings, experiments, results, calibration and HumanTwin exchange (`src/core/schema`)
- JSON Schema files for other systems (`schemas/`)
- A status page that lists the planned modules (Korean and English)

## Documents (in Korean)

- [HumanTwin analysis](docs/HUMANTWIN_ANALYSIS.md)
- [Architecture](docs/ARCHITECTURE.md): system diagram, folders, decisions
- [Data model](docs/DATA_MODEL.md)
- [Indoor CAD pipeline](docs/CAD_PIPELINE.md)
- [Visual design guidelines](docs/DESIGN_GUIDELINES.md)
- [Mathematical model design](docs/MODEL.md)
- [Roadmap](docs/ROADMAP.md)

## Development

Requires Node.js 22.18 or later.

```bash
npm install
npm run dev            # development server
npm run test:coverage  # tests
npm run lint
npm run build          # type check and build
npm run schemas        # regenerate the JSON Schema files
```

## Data policy

- Every time series carries its origin: simulated, forecast, synthetic or measured.
- API keys, measured data, personal data, source drawings and design references never enter this repository.

Related project: [HumanTwin](https://github.com/nxlabai/HumanTwin)
