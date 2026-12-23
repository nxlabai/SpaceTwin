import type { FloorPlan } from '../../src/core/schema/index.ts';
import { SCHEMA_VERSION } from '../../src/core/version.ts';

const assumed = <T>(value: T) => ({ basis: 'assumed' as const, value, rule: 'test default' });
const cad = <T>(value: T) => ({ basis: 'cad' as const, value, sourceRef: ['1F', '2A'] });

/** Smallest plan that uses every kind of element. Values are invented. */
export const smallPlan: FloorPlan = {
  schemaVersion: SCHEMA_VERSION,
  id: 'plan-test',
  source: {
    format: 'dwg', version: 'AC1032', sha256: 'a'.repeat(64), converter: { name: 'LibreDWG', version: '0.15' }, profileId: 'kr-generic',
  },
  transform: { metresPerUnit: 0.001, originM: [100, 50], rotationDeg: 0 },
  level: { id: 'L01', name: { ko: '1층' }, elevationM: 0 },
  spaces: [
    {
      id: 'L01-A101', status: 'confirmed', number: 'A101', name: { ko: '사무실', en: 'Office' }, spaceType: 'office',
      outlineM: [[0, 0], [6, 0], [6, 4], [0, 4]], holesM: [[[2, 1], [2.5, 1], [2.5, 1.5], [2, 1.5]]],
      statedAreaM2: 25.2, ceilingHeightM: cad(2.7), floorFinish: assumed('carpet-tile'),
    },
    {
      id: 'L01-A102', status: 'auto', number: 'A102', name: { ko: '복도' }, spaceType: 'corridor',
      outlineM: [[6, 0], [8, 0], [8, 4], [6, 4]], ceilingHeightM: { basis: 'user', value: 2.5 }, floorFinish: assumed('vinyl-tile'), zoneId: 'L01-A101',
    },
  ],
  walls: [{
    id: 'W1', status: 'auto', sourceRef: ['1F', '30'], axisM: [[6, 0], [6, 4]], thicknessM: cad(0.1), heightM: assumed(2.7), wallType: 'partition', finish: assumed('paint-white'),
  }],
  columns: [{ id: 'C1', status: 'auto', outlineM: [[2, 1], [2.5, 1], [2.5, 1.5], [2, 1.5]], heightM: assumed(2.7), deducted: true }],
  openings: [{
    id: 'D1', status: 'auto', kind: 'door', wallId: 'W1', joins: ['L01-A101', 'L01-A102'], spanM: [[6, 1], [6, 2]], heightM: cad(2.1), sillHeightM: assumed(0),
    swing: { hinge: 'start', side: 'left' },
  }],
  virtualBoundaries: [{ id: 'V1', status: 'edited', lineM: [[8, 0], [8, 4]], joins: ['L01-A102', 'outdoor'] }],
  items: [{
    id: 'I1', status: 'auto', category: 'furniture', definitionId: 'shape:0123456789abcdef', model: 'chair-task', spaceId: 'L01-A101',
    positionM: [1, 1, 0], rotationDeg: 90, mirrored: false, widthM: 0.6, depthM: 0.6, heightM: assumed(0.9),
  }],
  sensors: [{ id: 'S1', status: 'confirmed', spaceId: 'L01-A101', quantities: ['temperature', 'co2'], positionM: [3, 2, 1.1] }],
  edits: [{
    id: 'E0001', at: '2027-01-01T09:00:00+09:00', command: { type: 'split', target: 'L01-A102', lineM: [[8, 0], [8, 4]] },
    created: [{ id: 'V1', atM: [8, 2] }, { id: 'L01-A102', atM: [7, 2] }], deleted: ['L01-S007'],
  }],
};
