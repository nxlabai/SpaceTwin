import type { Findings } from '../cad/edits/session.ts';
import { SCHEMA_VERSION } from '../core/version.ts';

/** Empty floor to draw on. It comes from no drawing, so it has neither a source nor a transform. */
export const blankFindings = (id = 'my-plan'): Findings => ({
  base: {
    schemaVersion: SCHEMA_VERSION, id, level: { id: 'L01', name: { ko: '1층', en: 'Level 1' }, elevationM: 0 },
    spaces: [], walls: [], columns: [], openings: [], virtualBoundaries: [], items: [], sensors: [], edits: [],
  },
  tags: [], notes: [], areas: [], retired: [],
});
