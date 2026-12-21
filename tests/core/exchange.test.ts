import { describe, expect, it } from 'vitest';
import { calibrationRecordSchema, humanTwinRecordSchema, spaceTwinExportSchema } from '../../src/core/schema/index.ts';
import { INTERFACE_VERSION, SCHEMA_VERSION } from '../../src/core/version.ts';

const record = {
  interfaceVersion: INTERFACE_VERSION,
  dataClass: 'mock',
  pseudonymId: 'P-A001',
  genotypes: [{ gene: 'FLG', variant: 'K4022X', zygosity: 'heterozygous', method: 'mock' }],
};
const ok = (v: unknown) => humanTwinRecordSchema.safeParse(v).success;

describe('HumanTwin record', () => {
  it('accepts a mock record', () => expect(ok(record)).toBe(true));

  it('rejects fields it does not know, such as direct identifiers', () => {
    expect(ok({ ...record, name: 'Someone' })).toBe(false);
    expect(ok({ ...record, birthDate: '2000-01-01' })).toBe(false);
  });

  it('rejects the simulated plate that the current HumanTwin page exports', () => {
    // Shape of plateRecord() in HumanTwin v0.3.0: simulated wells, not a person's genotype.
    expect(ok({
      tool: 'HumanTwin', engineVersion: '0.3.0', kind: 'simulated plate (not measured data)', seed: 7,
      inputs: { target: 'K4022X' }, wells: [{ well: 'A1', genotype: 'WT', call: 'WT' }],
    })).toBe(false);
  });
});

describe('SpaceTwin export', () => {
  const zone = { zoneId: 'living', stayS: 60, pm25UgHPerM3: 1, pm10UgHPerM3: 1, co2PpmH: 1, tvocUgHPerM3: 1 };
  const data = {
    interfaceVersion: INTERFACE_VERSION, createdAt: '2027-01-01T00:00:00Z', timeOrigin: '2027-01-01T00:00:00Z',
    occupant: { pseudonymId: 'P-A001', stays: [{ zoneId: 'living', startS: 0, endS: 60 }] },
    environment: { provenance: { origin: 'synthetic', source: 'test', quality: 'unknown' }, timeS: [0], columns: [] },
    exposure: { pseudonymId: 'P-A001', coveredS: 60, byZone: [zone] },
  };
  const valid = (exposure: object) =>
    spaceTwinExportSchema.safeParse({ ...data, exposure: { ...data.exposure, ...exposure } }).success;

  it('accepts matching data', () => expect(valid({})).toBe(true));
  it("rejects another person's exposure", () => expect(valid({ pseudonymId: 'P-B002' })).toBe(false));
  it('rejects a zone listed twice', () => expect(valid({ coveredS: 120, byZone: [zone, zone] })).toBe(false));
  it('rejects a covered time that differs from the stays', () => expect(valid({ coveredS: 90 })).toBe(false));
});

describe('calibration record', () => {
  const window = (startS: number, endS: number) => ({ startS, endS });
  const metric = { quantity: 'co2', unit: 'ppm', n: 10, before: { mae: 2, rmse: 3 }, after: { mae: 1, rmse: 2 } };
  const calibration = {
    schemaVersion: SCHEMA_VERSION, calibrationId: 'CAL-1', experimentId: 'EXP-20270101-0001', modelVersion: '0.1.0',
    observation: { origin: 'synthetic', source: 'algorithm test', quality: 'unknown' },
    fitWindow: window(0, 100), holdoutWindow: window(100, 200),
    parameters: [{ id: 'k', unit: '1/h', before: 0.2, after: 0.3 }],
    holdoutMetrics: [metric],
  };
  const good = (v: unknown) => calibrationRecordSchema.safeParse(v).success;

  it('accepts separate fit and holdout windows', () => expect(good(calibration)).toBe(true));
  it('rejects a holdout window that overlaps the fit window', () => {
    expect(good({ ...calibration, holdoutWindow: window(99, 200) })).toBe(false);
  });
  it('rejects model output as the observation', () => {
    const observation = { origin: 'simulated', source: 'engine', quality: 'unknown', modelVersion: '0.1.0' };
    expect(good({ ...calibration, observation })).toBe(false);
  });
  it('rejects an RMSE below the MAE', () => {
    expect(good({ ...calibration, holdoutMetrics: [{ ...metric, after: { mae: 2, rmse: 1 } }] })).toBe(false);
  });
});
