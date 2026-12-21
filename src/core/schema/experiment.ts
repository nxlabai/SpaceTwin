import { z } from 'zod';
import { buildingSchema } from './building.ts';
import {
  OUTDOOR, checkRange, experimentIdSchema, fraction, idSchema, labelSchema, nonNegative, percent, positive,
  provenanceSchema, semverSchema, timed, timestampSchema,
} from './common.ts';
import { occupantSchema } from './occupant.ts';
import { increasing, timeSeriesSchema } from './series.ts';

const PM_ORDER = 'PM10 includes PM2.5 and cannot be lower';
const temperatureC = z.number().min(-60).max(80);
const band = (value: typeof temperatureC) => z.tuple([value, value])
  .refine(([min, max]) => min <= max, { message: 'minimum exceeds maximum' });
const isMultiple = (value: number, step: number) => {
  const n = value / step;
  return n > 0.5 && Math.abs(n - Math.round(n)) < 1e-9 * n;
};

const zoneStateSchema = z.strictObject({
  zoneId: idSchema,
  temperatureC,
  relativeHumidityPct: percent,
  pm25UgPerM3: nonNegative,
  pm10UgPerM3: nonNegative,
  co2Ppm: nonNegative,
  tvocUgPerM3: nonNegative,
}).superRefine((s, ctx) => {
  if (s.pm10UgPerM3 < s.pm25UgPerM3) ctx.addIssue({ code: 'custom', path: ['pm10UgPerM3'], message: PM_ORDER });
});
export type ZoneState = z.infer<typeof zoneStateSchema>;

/** Outdoor boundary condition: linear between points; a single point means constant. */
const outdoorSchema = z.strictObject({
  timeS: z.array(nonNegative).min(1),
  temperatureC: z.array(temperatureC),
  relativeHumidityPct: z.array(percent),
  pm25UgPerM3: z.array(nonNegative),
  pm10UgPerM3: z.array(nonNegative),
  co2Ppm: z.array(nonNegative),
  tvocUgPerM3: z.array(nonNegative),
}).superRefine((o, ctx) => {
  if (o.timeS[0] !== 0 || !increasing(o.timeS)) {
    ctx.addIssue({ code: 'custom', path: ['timeS'], message: 'timeS must start at 0 and increase' });
  }
  for (const [key, column] of Object.entries(o)) {
    if (column.length !== o.timeS.length) ctx.addIssue({ code: 'custom', path: [key], message: 'length differs from timeS' });
  }
  if (o.pm10UgPerM3.some((v, i) => v < (o.pm25UgPerM3[i] ?? 0))) {
    ctx.addIssue({ code: 'custom', path: ['pm10UgPerM3'], message: PM_ORDER });
  }
});

/** Every model parameter carries its basis, as in HumanTwin's parameters.json. */
const parameterSchema = z.strictObject({
  id: idSchema,
  value: z.number(),
  unit: z.string().min(1),
  basis: z.enum(['sourced', 'assumed', 'calibrated']),
  reference: z.string().min(1).optional(),
  note: z.string().optional(),
}).superRefine((p, ctx) => {
  if (p.basis !== 'assumed' && !p.reference) {
    ctx.addIssue({ code: 'custom', path: ['reference'], message: `a ${p.basis} parameter needs a reference` });
  }
});

const eventSchema = z.discriminatedUnion('kind', [
  timed({ kind: z.literal('opening'), openingId: idSchema, openFraction: fraction }),
  timed({ kind: z.literal('device'), deviceId: idSchema, level: fraction }),
  timed({ kind: z.literal('occupancy'), zoneId: idSchema, persons: z.int().nonnegative() }),
  timed({
    kind: z.literal('source'),
    zoneId: idSchema,
    label: z.string().min(1),
    emission: z.strictObject({
      pm25UgPerH: nonNegative.optional(),
      pm10UgPerH: nonNegative.optional(),
      co2GPerH: nonNegative.optional(),
      tvocUgPerH: nonNegative.optional(),
      moistureKgPerH: nonNegative.optional(),
      heatW: nonNegative.optional(),
    }),
  }),
]);

const controllerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('none') }),
  z.strictObject({
    kind: z.literal('schedule'),
    entries: z.array(timed({ deviceId: idSchema, level: fraction })),
  }),
  z.strictObject({
    kind: z.literal('predictive'),
    horizonS: positive,
    decideEveryS: positive,
    targets: z.strictObject({
      temperatureC: band(temperatureC),
      relativeHumidityPct: band(percent),
      pm25MaxUgPerM3: positive,
      co2MaxPpm: positive,
    }),
  }),
]);

const scenarioSchema = z.strictObject({
  id: idSchema,
  label: labelSchema,
  controller: controllerSchema,
  events: z.array(eventSchema),
});
export type Scenario = z.infer<typeof scenarioSchema>;

/** Everything needed to repeat a run. Same config + model version + seed gives the same result. */
export const experimentConfigSchema = z.strictObject({
  schemaVersion: semverSchema,
  experimentId: experimentIdSchema,
  title: z.string().min(1),
  createdAt: timestampSchema,
  seed: z.int().nonnegative(),
  building: buildingSchema,
  initialState: z.array(zoneStateSchema),
  boundary: z.strictObject({ outdoor: outdoorSchema, provenance: provenanceSchema }),
  durationS: positive,
  solver: z.strictObject({ method: z.literal('implicit-euler'), stepS: positive, outputEveryS: positive }),
  parameters: z.array(parameterSchema),
  occupants: z.array(occupantSchema),
  scenarios: z.array(scenarioSchema).min(1),
}).superRefine((e, ctx) => {
  const issue = (message: string, path: PropertyKey[]) => ctx.addIssue({ code: 'custom', message, path });
  const zones = new Set(e.building.zones.map((z) => z.id));
  const devices = new Set(e.building.devices.map((d) => d.id));
  const openings = new Set(e.building.openings.map((o) => o.id));

  for (const id of zones) {
    const n = e.initialState.filter((s) => s.zoneId === id).length;
    if (n === 0) issue(`missing initial state: ${id}`, ['initialState']);
    if (n > 1) issue(`duplicate initial state: ${id}`, ['initialState']);
  }
  e.initialState.forEach((s, i) => {
    if (!zones.has(s.zoneId)) issue(`unknown zone: ${s.zoneId}`, ['initialState', i]);
  });
  const { timeS } = e.boundary.outdoor;
  if (timeS.length > 1 && (timeS.at(-1) ?? 0) < e.durationS) issue('outdoor data ends before the run', ['boundary', 'outdoor', 'timeS']);
  if (!isMultiple(e.durationS, e.solver.stepS)) issue('durationS must be a multiple of stepS', ['durationS']);
  const checkSpan = (v: { startS: number; endS: number }, path: PropertyKey[]) => {
    checkRange(v, ctx, path);
    if (v.endS > e.durationS) issue('ends after the run', path);
  };
  if (!isMultiple(e.solver.outputEveryS, e.solver.stepS)) {
    issue('outputEveryS must be a multiple of stepS', ['solver', 'outputEveryS']);
  }
  for (const key of ['parameters', 'scenarios'] as const) {
    const ids = e[key].map((v) => v.id);
    if (new Set(ids).size !== ids.length) issue(`duplicate id in ${key}`, [key]);
  }
  e.occupants.forEach((o, i) => o.stays.forEach((s, j) => {
    const path = ['occupants', i, 'stays', j];
    if (s.endS > e.durationS) issue('ends after the run', path);
    if (s.zoneId !== OUTDOOR && !zones.has(s.zoneId)) issue(`unknown zone: ${s.zoneId}`, path);
  }));
  e.scenarios.forEach((s, i) => {
    if (s.controller.kind === 'schedule') {
      s.controller.entries.forEach((entry, j) => {
        const path = ['scenarios', i, 'controller', 'entries', j];
        checkSpan(entry, path);
        if (!devices.has(entry.deviceId)) issue(`unknown device: ${entry.deviceId}`, path);
      });
    }
    s.events.forEach((event, j) => {
      const path = ['scenarios', i, 'events', j];
      checkSpan(event, path);
      if (event.kind === 'opening' && !openings.has(event.openingId)) issue(`unknown opening: ${event.openingId}`, path);
      if (event.kind === 'device' && !devices.has(event.deviceId)) issue(`unknown device: ${event.deviceId}`, path);
      if (event.kind === 'source' && (event.emission.pm10UgPerH ?? 0) < (event.emission.pm25UgPerH ?? 0)) issue(PM_ORDER, path);
      if ('zoneId' in event && !zones.has(event.zoneId)) issue(`unknown zone: ${event.zoneId}`, path);
    });
  });
});
export type ExperimentConfig = z.infer<typeof experimentConfigSchema>;

/** Result of one scenario, with the numerical checks that make it usable as evidence. */
export const runRecordSchema = z.strictObject({
  schemaVersion: semverSchema,
  runId: idSchema,
  experimentId: experimentIdSchema,
  scenarioId: idSchema,
  configSha256: z.string().regex(/^[0-9a-f]{64}$/),
  modelVersion: semverSchema,
  startedAt: timestampSchema,
  wallTimeMs: nonNegative,
  diagnostics: z.strictObject({
    steps: z.int().positive(),
    maxMassBalanceRelativeError: nonNegative,
    minConcentration: z.number(),
  }),
  series: timeSeriesSchema,
});
export type RunRecord = z.infer<typeof runRecordSchema>;
