import { describe, expect, it } from 'vitest';
import { buildingSchema, zoneAreaM2, zoneVolumeM3 } from '../../src/core/schema/index.ts';
import { twoZoneBuilding as b } from '../fixtures/two-zone.ts';

const messages = (input: unknown) => {
  const r = buildingSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('building schema', () => {
  it('accepts a valid building', () => expect(messages(b)).toEqual([]));

  it('survives a JSON round trip', () => {
    expect(buildingSchema.parse(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });

  it('rejects duplicate ids across object kinds', () => {
    const input = { ...b, sensors: b.sensors.map((s) => ({ ...s, id: 'living' })) };
    expect(messages(input)).toContain('duplicate id: living');
  });

  it.each([
    ['opening', { openings: b.openings.map((o) => ({ ...o, to: 'attic' })) }],
    ['surface', { surfaces: b.surfaces.map((s) => ({ ...s, adjacentTo: 'attic' })) }],
    ['device', { devices: b.devices.map((d) => ({ ...d, zoneId: 'attic' })) }],
    ['sensor', { sensors: b.sensors.map((s) => ({ ...s, zoneId: 'attic' })) }],
  ])('rejects an unknown zone in %s', (_, patch) => {
    expect(messages({ ...b, ...patch })).toContain('unknown zone: attic');
  });

  it('rejects an opening that joins a zone to itself', () => {
    const openings = b.openings.map((o) => ({ ...o, from: 'living', to: 'living' }));
    expect(messages({ ...b, openings })).toContain('opening must join two different spaces');
  });

  it('reserves the id "outdoor"', () => {
    const [z] = b.zones;
    expect(messages({ ...b, zones: [...b.zones, { ...z, id: 'outdoor' }] })).toContain('"outdoor" is reserved');
  });

  it('rejects a footprint without area', () => {
    const zones = b.zones.map((z) => ({ ...z, footprintM: [[0, 0], [1, 0], [2, 0]] }));
    expect(messages({ ...b, zones })).toContain('footprint has no area');
  });

  it('rejects an air volume larger than the room', () => {
    const zones = b.zones.map((z) => ({ ...z, airVolumeM3: 1e9 }));
    expect(messages({ ...b, zones })).toContain('air volume exceeds the room volume');
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 0])('rejects ceiling height %s', (ceilingHeightM) => {
    expect(messages({ ...b, zones: b.zones.map((z) => ({ ...z, ceilingHeightM })) })).not.toEqual([]);
  });
});

describe('zone geometry', () => {
  const [living, bedroom] = b.zones;
  it('derives area from the footprint, whatever its orientation', () => {
    expect(zoneAreaM2(living!)).toBeCloseTo(20);
    expect(zoneAreaM2({ ...living!, footprintM: [...living!.footprintM].reverse() })).toBeCloseTo(20);
  });
  it('derives volume from area and height unless an air volume is given', () => {
    expect(zoneVolumeM3(living!)).toBeCloseTo(48);
    expect(zoneVolumeM3(bedroom!)).toBe(26);
  });
});
