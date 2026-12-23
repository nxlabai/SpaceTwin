# SpaceTwin

한국어: [README.ko.md](README.ko.md)

A research platform for environmental digital twins. It is being built to compute temperature, humidity and pollutant changes in indoor spaces and to compare virtual experiments.

> **Early development.** Data contracts and tools that read CAD drawings exist; there is no simulation feature yet. For research use. Not for diagnosis or treatment decisions.

## What exists now

- Schemas and validation for floor plans, buildings, experiments, results, calibration and HumanTwin exchange (`src/core/schema`)
- A DXF reader with layer and block lists (`src/cad`) and a DWG conversion command (`tools/cad`, needs a separate LibreDWG download)
- Recognition of walls, rooms, areas, doors, windows, furniture and machines in a DXF plan (`src/cad/recognize`). Tested on synthetic plans and one real drawing
- JSON Schema files for other systems (`schemas/`)
- A 2D plan with materials, furniture and shadows, a 3D view that can be turned, and an isometric view (`src/scene`). Materials and heights are marked as estimates
- The page frame with all 11 menus and a dashboard (Korean and English). It starts with an invented factory
- Editing of furniture, machines, lamps and surfaces, and drawing rooms without a CAD file. You can start from an example apartment or an empty plan (`src/core/catalogue.ts`, `src/presets`)
- A page that opens a DXF in the browser to review and correct what was recognised. Corrections are saved to a file and carried over to a revised drawing (`src/app/review`, `src/cad/edits`)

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
npm run example        # regenerate the example plan of the page
npm run check:picture  # colours, wall positions and changes of the pictures (needs Chrome)
```

Sections 3 and 5.4 of the [indoor CAD pipeline](docs/CAD_PIPELINE.md) explain how to set up and use the CAD commands.

## Data policy

- Every time series carries its origin: simulated, forecast, synthetic or measured.
- API keys, measured data, personal data, source drawings and design references never enter this repository.

Related project: [HumanTwin](https://github.com/nxlabai/HumanTwin)
