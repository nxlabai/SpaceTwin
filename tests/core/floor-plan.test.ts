import { describe, expect, it } from 'vitest';
import { buildingSchema, drawingToPlan, floorPlanSchema, planToDrawing, spaceAreaM2, zoneAreaM2, zoneVolumeM3 } from '../../src/core/schema/index.ts';
import type { FloorPlan } from '../../src/core/schema/index.ts';
import { smallPlan as p } from '../fixtures/small-plan.ts';
import { twoZoneBuilding } from '../fixtures/two-zone.ts';

const messages = (input: unknown, schema: typeof floorPlanSchema | typeof buildingSchema = floorPlanSchema) => {
  const r = schema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};
const [office, corridor] = p.spaces as [FloorPlan['spaces'][number], FloorPlan['spaces'][number]];
const withSpace = (patch: object) => ({ ...p, spaces: [office, { ...corridor, ...patch }] });

describe('floor plan schema', () => {
  it('accepts a plan with every kind of element and survives a JSON round trip', () => {
    expect(floorPlanSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('accepts a plan drawn by hand', () => {
    expect(messages(Object.fromEntries(Object.entries(p).filter(([key]) => key !== 'source' && key !== 'transform')))).toEqual([]);
  });

  it.each([
    ['a drawing value without its place in the drawing', { basis: 'cad', value: 2.7 }],
    ['an estimate without its rule', { basis: 'assumed', value: 2.7 }],
    ['a user value that claims a place in the drawing', { basis: 'user', value: 2.7, sourceRef: ['1'] }],
    ['a value without a basis', 2.7],
  ])('rejects %s', (_, ceilingHeightM) => { expect(messages(withSpace({ ceilingHeightM }))).not.toEqual([]); });

  it.each<[string, unknown, string]>([
    ['a repeated id', { ...p, walls: p.walls.map((w) => ({ ...w, id: 'L01-A101' })) }, 'duplicate id: L01-A101'],
    ['the reserved id', withSpace({ id: 'outdoor' }), '"outdoor" is reserved'],
    ['a repeated room number', withSpace({ number: 'A101' }), 'duplicate room number: A101'],
    ['overlapping spaces', withSpace({ outlineM: [[5, 0], [8, 0], [8, 4], [5, 4]] }), 'overlaps L01-A102'],
    ['an outline that crosses itself', withSpace({ outlineM: [[6, 0], [8, 0], [6, 4], [9, 4]] }), 'outline crosses itself'],
    ['a hole outside the outline', withSpace({ holesM: [[[20, 0], [21, 0], [21, 1]]] }), 'hole reaches outside the outline'],
    ['a zone that does not exist', withSpace({ zoneId: 'L01-X' }), 'unknown space: L01-X'],
    ['a space that stands for itself by name', withSpace({ zoneId: 'L01-A102' }), 'zoneId must name a space that stands for itself'],
    ['an opening in no wall', { ...p, openings: p.openings.map((o) => ({ ...o, wallId: 'W9' })) }, 'unknown wall: W9'],
    ['an opening into one space only', { ...p, openings: p.openings.map((o) => ({ ...o, joins: ['L01-A101', 'L01-A101'] })) }, 'must join two different spaces'],
    ['an item in no space', { ...p, items: p.items.map((i) => ({ ...i, spaceId: 'L01-X' })) }, 'unknown space: L01-X'],
    ['a sensor in no space', { ...p, sensors: p.sensors.map((s) => ({ ...s, spaceId: 'L01-X' })) }, 'unknown space: L01-X'],
    ['a deleted id that is used again', { ...p, edits: [{ ...p.edits[0], action: 'delete', target: 'W1' }] }, 'id was deleted and cannot be used again: W1'],
    ['a source without a transform', { ...p, transform: undefined }, 'source and transform belong together'],
  ])('rejects %s', (_, input, message) => { expect(messages(input)).toContain(message); });

  it('allows outlines that differ by less than a millimetre and spaces the user rejected', () => {
    expect(messages(withSpace({ outlineM: [[5.9998, 0], [8, 0], [8, 4], [5.9998, 4]] }))).toEqual([]);
    expect(messages(withSpace({ outlineM: [[5, 0], [8, 0], [8, 4], [5, 4]], status: 'rejected' }))).toEqual([]);
  });

  it('subtracts holes from the area', () => { expect(spaceAreaM2(office)).toBeCloseTo(23.75, 9); });
});

it.each([0, 37.5, -90])('returns to the same drawing point after a turn of %s degrees', (rotationDeg) => {
  const t = { metresPerUnit: 0.001, originM: [259.9, 117.2] as [number, number], rotationDeg };
  const point = [187804.9987, 133775.0004] as const;
  const back = planToDrawing(t, drawingToPlan(t, point));
  expect(Math.hypot(back[0] - point[0], back[1] - point[1])).toBeLessThan(0.01);
});

describe('building changes in 0.2.0', () => {
  const [zone] = twoZoneBuilding.zones;
  it('still reads a 0.1.0 file', () => {
    expect(messages({ ...twoZoneBuilding, schemaVersion: '0.1.0' }, buildingSchema)).toEqual([]);
  });

  it('takes holes out of the zone area and volume', () => {
    const holed = { ...zone!, holesM: [[[1, 1], [2, 1], [2, 2], [1, 2]]] as [number, number][][] };
    expect(zoneAreaM2(holed)).toBeCloseTo(19);
    expect(zoneVolumeM3(holed)).toBeCloseTo(45.6);
    expect(messages({ ...twoZoneBuilding, zones: [{ ...holed, airVolumeM3: 46 }, twoZoneBuilding.zones[1]] }, buildingSchema)).toContain('air volume exceeds the room volume');
  });

  it('accepts open boundaries and levels', () => {
    const openings = twoZoneBuilding.openings.map((o) => ({ ...o, kind: 'open' }));
    expect(messages({ ...twoZoneBuilding, zones: twoZoneBuilding.zones.map((z) => ({ ...z, levelId: 'L01' })), openings }, buildingSchema)).toEqual([]);
  });

  it('handles as many spaces and zones as a factory floor has', () => {
    const at = (i: number): [number, number][] => {
      const [x, y] = [(i % 15) * 10, Math.floor(i / 15) * 10];
      return [[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]];
    };
    const zones = Array.from({ length: 150 }, (_, i) => ({ ...zone!, id: `Z${String(i)}`, footprintM: at(i) }));
    expect(messages({ ...twoZoneBuilding, zones, openings: [], surfaces: [], devices: [], sensors: [] }, buildingSchema)).toEqual([]);
    const spaces = Array.from({ length: 150 }, (_, i) => ({ ...corridor, id: `S${String(i)}`, number: String(i), outlineM: at(i), zoneId: undefined }));
    expect(messages({ ...p, spaces: JSON.parse(JSON.stringify(spaces)) as unknown, openings: [], virtualBoundaries: [], items: [], sensors: [], edits: [] })).toEqual([]);
  });
});
