import { SCHEMA_VERSION } from '../../src/core/version.ts';
import type { Building, ExperimentConfig, ZoneState } from '../../src/core/schema/index.ts';

/** Smallest building that exercises every reference type. Values are arbitrary test inputs. */
export const twoZoneBuilding: Building = {
  schemaVersion: SCHEMA_VERSION,
  id: 'bldg-test',
  name: { ko: '시험용 건물', en: 'Test building' },
  buildingType: 'apartment',
  zones: [
    {
      id: 'living',
      name: { ko: '거실', en: 'Living room' },
      zoneType: 'living-room',
      footprintM: [[0, 0], [5, 0], [5, 4], [0, 4]],
      floorElevationM: 0,
      ceilingHeightM: 2.4,
      heatCapacityJPerK: 1_500_000,
    },
    {
      id: 'bedroom',
      name: { ko: '침실', en: 'Bedroom' },
      zoneType: 'bedroom',
      footprintM: [[5, 0], [8, 0], [8, 4], [5, 4]],
      floorElevationM: 0,
      ceilingHeightM: 2.4,
      airVolumeM3: 26,
      heatCapacityJPerK: 900_000,
    },
  ],
  openings: [
    {
      id: 'door-1', kind: 'door', from: 'living', to: 'bedroom', areaM2: 1.8, openFraction: 1,
      positionM: [5, 2, 1],
      flow: { model: 'prescribed', netM3PerH: 0, exchangeM3PerH: 100 },
    },
    {
      id: 'window-1', kind: 'window', from: 'outdoor', to: 'living', areaM2: 1.5, openFraction: 0,
      positionM: [0, 2, 1.2],
      flow: { model: 'prescribed', netM3PerH: 0, exchangeM3PerH: 60 },
    },
  ],
  surfaces: [
    { id: 'wall-1', kind: 'wall', zoneId: 'living', adjacentTo: 'outdoor', areaM2: 10, uValueWPerM2K: 0.3 },
  ],
  devices: [
    {
      id: 'purifier-1', kind: 'purifier', zoneId: 'living', positionM: [1, 1, 0], ratedPowerW: 40,
      cadrPm25M3PerH: 300, cadrPm10M3PerH: 300,
    },
  ],
  sensors: [
    { id: 'sensor-1', zoneId: 'living', quantities: ['temperature', 'pm25'], positionM: [2, 2, 1.1], adapter: 'virtual' },
  ],
};

const state = (zoneId: string): ZoneState => ({
  zoneId, temperatureC: 22, relativeHumidityPct: 45, pm25UgPerM3: 12, pm10UgPerM3: 20, co2Ppm: 600, tvocUgPerM3: 150,
});

export const experiment: ExperimentConfig = {
  schemaVersion: SCHEMA_VERSION,
  experimentId: 'EXP-20270101-0001',
  title: 'Schema fixture',
  createdAt: '2027-01-01T09:00:00+09:00',
  seed: 7,
  building: twoZoneBuilding,
  initialState: [state('living'), state('bedroom')],
  boundary: {
    outdoor: {
      timeS: [0, 3600],
      temperatureC: [0, 1],
      relativeHumidityPct: [40, 40],
      pm25UgPerM3: [30, 35],
      pm10UgPerM3: [50, 60],
      co2Ppm: [420, 420],
      tvocUgPerM3: [50, 50],
    },
    provenance: { origin: 'synthetic', source: 'test fixture', quality: 'unknown' },
  },
  durationS: 3600,
  solver: { method: 'implicit-euler', stepS: 30, outputEveryS: 60 },
  parameters: [
    { id: 'pm25_deposition', value: 0.2, unit: '1/h', basis: 'assumed', note: 'test value' },
  ],
  occupants: [
    { pseudonymId: 'P-A001', stays: [{ zoneId: 'living', startS: 0, endS: 1800 }, { zoneId: 'bedroom', startS: 1800, endS: 3600 }] },
  ],
  scenarios: [
    { id: 'A', label: { ko: '제어 없음', en: 'No control' }, controller: { kind: 'none' }, events: [] },
    {
      id: 'B', label: { ko: '고정 스케줄', en: 'Fixed schedule' },
      controller: { kind: 'schedule', entries: [{ deviceId: 'purifier-1', startS: 600, endS: 1200, level: 1 }] },
      events: [{ kind: 'opening', openingId: 'window-1', startS: 0, endS: 300, openFraction: 1 }],
    },
  ],
};
