import { z } from 'zod';
import {
  buildingSchema, calibrationRecordSchema, experimentConfigSchema, floorPlanSchema, humanTwinRecordSchema, runRecordSchema, spaceTwinExportSchema,
} from './index.ts';

const NOTE = 'Generated from src/core/schema. Cross-field rules (references, overlaps, ordering) are enforced by the TypeScript validators only.';

/** JSON Schema documents for other systems, keyed by file name. */
export const jsonSchemas = (): Record<string, object> => Object.fromEntries(
  Object.entries({
    building: buildingSchema,
    'floor-plan': floorPlanSchema,
    'experiment-config': experimentConfigSchema,
    'run-record': runRecordSchema,
    'calibration-record': calibrationRecordSchema,
    'spacetwin-export': spaceTwinExportSchema,
    'humantwin-record': humanTwinRecordSchema,
  }).map(([name, schema]) => [`${name}.schema.json`, { ...z.toJSONSchema(schema), title: name, description: NOTE }]),
);
