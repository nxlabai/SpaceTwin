import { describe, expect, it } from 'vitest';
import { experimentConfigSchema, occupantSchema, timeSeriesSchema } from '../../src/core/schema/index.ts';
import { experiment as e } from '../fixtures/two-zone.ts';

const messages = (input: unknown) => {
  const r = experimentConfigSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe('experiment config', () => {
  it('accepts a valid experiment and survives a JSON round trip', () => {
    expect(experimentConfigSchema.parse(JSON.parse(JSON.stringify(e)))).toEqual(e);
  });

  it('requires exactly one initial state per zone', () => {
    expect(messages({ ...e, initialState: e.initialState.slice(1) })).toContain('missing initial state: living');
    expect(messages({ ...e, initialState: [...e.initialState, e.initialState[0]] })).toContain('duplicate initial state: living');
  });

  it('rejects PM10 below PM2.5, indoors and outdoors', () => {
    const initialState = e.initialState.map((s) => ({ ...s, pm10UgPerM3: s.pm25UgPerM3 - 1 }));
    expect(messages({ ...e, initialState })).toContain('PM10 includes PM2.5 and cannot be lower');
    const outdoor = { ...e.boundary.outdoor, pm10UgPerM3: [10, 10] };
    expect(messages({ ...e, boundary: { ...e.boundary, outdoor } })).toContain('PM10 includes PM2.5 and cannot be lower');
  });

  it('rejects boundary columns of unequal length and times that do not increase', () => {
    const o = e.boundary.outdoor;
    const withOutdoor = (outdoor: unknown) => messages({ ...e, boundary: { ...e.boundary, outdoor } });
    expect(withOutdoor({ ...o, temperatureC: [0] })).toContain('length differs from timeS');
    expect(withOutdoor({ ...o, timeS: [0, 0] })).toContain('timeS must start at 0 and increase');
  });

  it('rejects references to unknown devices, openings and zones', () => {
    const scenarios = [{
      ...e.scenarios[1],
      controller: { kind: 'schedule', entries: [{ deviceId: 'nope', startS: 0, endS: 1, level: 1 }] },
      events: [
        { kind: 'opening', openingId: 'nope', startS: 0, endS: 1, openFraction: 1 },
        { kind: 'source', zoneId: 'nope', startS: 0, endS: 1, label: 'cooking', emission: { pm25UgPerH: 1, pm10UgPerH: 1 } },
      ],
    }];
    expect(messages({ ...e, scenarios })).toEqual(['unknown device: nope', 'unknown opening: nope', 'unknown zone: nope']);
  });

  it('rejects a source that emits more PM2.5 than PM10', () => {
    const events = [{ kind: 'source', zoneId: 'living', startS: 0, endS: 1, label: 'cooking', emission: { pm25UgPerH: 2, pm10UgPerH: 1 } }];
    expect(messages({ ...e, scenarios: [{ ...e.scenarios[0], events }] })).toContain('PM10 includes PM2.5 and cannot be lower');
  });

  it('rejects an occupant who stays in an unknown zone', () => {
    const occupants = [{ pseudonymId: 'P-A001', stays: [{ zoneId: 'attic', startS: 0, endS: 1 }] }];
    expect(messages({ ...e, occupants })).toContain('unknown zone: attic');
  });

  it('rejects an output interval that is not a multiple of the step', () => {
    expect(messages({ ...e, solver: { ...e.solver, outputEveryS: 45 } })).toContain('outputEveryS must be a multiple of stepS');
    expect(messages({ ...e, solver: { ...e.solver, stepS: 0.1, outputEveryS: 0.3 } })).toEqual([]);
  });
});

describe('experiment time span', () => {
  it('requires outdoor data for the whole run, or one constant point', () => {
    const o = e.boundary.outdoor;
    const cut = (n: number) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.slice(0, n)]));
    expect(messages({ ...e, durationS: 7200 })).toContain('outdoor data ends before the run');
    expect(messages({ ...e, boundary: { ...e.boundary, outdoor: cut(1) } })).toEqual([]);
  });
  it('rejects a duration that is not a multiple of the step', () => {
    expect(messages({ ...e, durationS: 3590 })).toContain('durationS must be a multiple of stepS');
  });
  it('rejects events, schedules and stays beyond the end of the run', () => {
    const late = { startS: 0, endS: 3601 };
    const scenarios = [{
      ...e.scenarios[0],
      controller: { kind: 'schedule', entries: [{ ...late, deviceId: 'purifier-1', level: 1 }] },
      events: [{ ...late, kind: 'occupancy', zoneId: 'living', persons: 1 }],
    }];
    const occupants = [{ pseudonymId: 'P-A001', stays: [{ ...late, zoneId: 'living' }] }];
    expect(messages({ ...e, scenarios, occupants }).filter((m) => m === 'ends after the run')).toHaveLength(3);
  });
  it('rejects control targets whose minimum exceeds the maximum', () => {
    const controller = {
      kind: 'predictive', horizonS: 3600, decideEveryS: 600,
      targets: { temperatureC: [30, 20], relativeHumidityPct: [70, 40], pm25MaxUgPerM3: 15, co2MaxPpm: 1000 },
    };
    const found = messages({ ...e, scenarios: [{ ...e.scenarios[0], controller }] });
    expect(found.filter((m) => m === 'minimum exceeds maximum')).toHaveLength(2);
  });
});

describe('occupant', () => {
  const stay = (startS: number, endS: number) => ({ zoneId: 'living', startS, endS });
  it('rejects overlapping stays, in any order', () => {
    const stays = [stay(100, 200), stay(0, 101)];
    expect(occupantSchema.safeParse({ pseudonymId: 'P-A001', stays }).success).toBe(false);
  });
  it('accepts stays that touch', () => {
    const stays = [stay(100, 200), stay(0, 100)];
    expect(occupantSchema.safeParse({ pseudonymId: 'P-A001', stays }).success).toBe(true);
  });
  it('rejects an id that is not a pseudonym', () => {
    expect(occupantSchema.safeParse({ pseudonymId: 'person@example.com', stays: [] }).success).toBe(false);
  });
});

describe('time series', () => {
  const series = {
    provenance: { origin: 'simulated', source: 'engine', quality: 'unknown', modelVersion: '0.1.0' },
    timeS: [0, 60],
    columns: [{ zoneId: 'living', quantity: 'co2', unit: 'ppm', values: [600, null] }],
  };
  const ok = (v: unknown) => timeSeriesSchema.safeParse(v).success;
  it('accepts gaps as null', () => expect(ok(series)).toBe(true));
  it('rejects a unit that does not belong to the quantity', () => {
    expect(ok({ ...series, columns: [{ ...series.columns[0], unit: 'µg/m³' }] })).toBe(false);
  });
  it('rejects columns of unequal length', () => {
    expect(ok({ ...series, columns: [{ ...series.columns[0], values: [600] }] })).toBe(false);
  });
  it('rejects duplicate columns', () => {
    expect(ok({ ...series, columns: [series.columns[0], series.columns[0]] })).toBe(false);
  });
  it('rejects impossible model output but keeps raw sensor readings', () => {
    const co2 = { ...series, columns: [{ ...series.columns[0], values: [600, -1] }] };
    const rh = { ...series, columns: [{ zoneId: 'living', quantity: 'relativeHumidity', unit: '%', values: [40, 101] }] };
    expect(ok(co2)).toBe(false);
    expect(ok(rh)).toBe(false);
    expect(ok({ ...co2, provenance: { origin: 'measured', source: 'sensor', quality: 'suspect' } })).toBe(true);
  });
  it('requires a model version for simulated and forecast data', () => {
    const bare = { source: 'engine', quality: 'unknown' };
    expect(ok({ ...series, provenance: { ...bare, origin: 'simulated' } })).toBe(false);
    expect(ok({ ...series, provenance: { ...bare, origin: 'forecast' } })).toBe(false);
  });
});
