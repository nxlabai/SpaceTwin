import { z } from 'zod';
import { checkRange, idSchema, nonNegative, pseudonymSchema, timed } from './common.ts';

/** A virtual or pseudonymised person. Time not covered by a stay is "unknown", not zero exposure. */
export const occupantSchema = z.strictObject({
  pseudonymId: pseudonymSchema,
  stays: z.array(timed({ zoneId: idSchema })),
}).superRefine((o, ctx) => {
  o.stays.forEach((s, i) => checkRange(s, ctx, ['stays', i]));
  const sorted = [...o.stays].sort((a, b) => a.startS - b.startS);
  if (sorted.some((s, i) => i > 0 && s.startS < (sorted[i - 1]?.endS ?? 0))) {
    ctx.addIssue({ code: 'custom', path: ['stays'], message: 'stays overlap' });
  }
});
export type Occupant = z.infer<typeof occupantSchema>;

/** Time integrals of zone concentration over the stays. Exposure only: not dose, not disease risk. */
export const exposureSummarySchema = z.strictObject({
  pseudonymId: pseudonymSchema,
  coveredS: nonNegative,
  byZone: z.array(z.strictObject({
    zoneId: idSchema,
    stayS: nonNegative,
    pm25UgHPerM3: nonNegative,
    pm10UgHPerM3: nonNegative,
    co2PpmH: nonNegative,
    tvocUgHPerM3: nonNegative,
  })),
}).superRefine((e, ctx) => {
  if (new Set(e.byZone.map((z) => z.zoneId)).size !== e.byZone.length) {
    ctx.addIssue({ code: 'custom', path: ['byZone'], message: 'duplicate zone' });
  }
  const total = e.byZone.reduce((sum, z) => sum + z.stayS, 0);
  if (Math.abs(total - e.coveredS) > 1e-6 * Math.max(1, total)) {
    ctx.addIssue({ code: 'custom', path: ['coveredS'], message: 'coveredS must equal the sum of stayS' });
  }
});
export type ExposureSummary = z.infer<typeof exposureSummarySchema>;
