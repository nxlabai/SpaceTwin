import { z } from 'zod';
import { QUANTITY_UNITS, idSchema, nonNegative, provenanceSchema, quantitySchema } from './common.ts';

export const increasing = (t: readonly number[]) => t.every((v, i) => i === 0 || v > (t[i - 1] ?? v));

/** Column-oriented series sharing one time axis. Gaps are null, never zero. */
export const timeSeriesSchema = z.strictObject({
  provenance: provenanceSchema,
  timeS: z.array(nonNegative).min(1),
  columns: z.array(z.strictObject({
    zoneId: idSchema,
    quantity: quantitySchema,
    unit: z.string(),
    values: z.array(z.number().nullable()),
  })),
}).superRefine((s, ctx) => {
  if (!increasing(s.timeS)) ctx.addIssue({ code: 'custom', path: ['timeS'], message: 'timeS must increase' });
  const keys = s.columns.map((c) => `${c.zoneId}/${c.quantity}`);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', path: ['columns'], message: 'duplicate column' });
  s.columns.forEach((c, i) => {
    // Raw sensor readings may drift out of range and are kept as evidence; everything else may not.
    const min = c.quantity === 'temperature' ? -273.15 : 0;
    const max = c.quantity === 'relativeHumidity' ? 100 : Infinity;
    if (s.provenance.origin !== 'measured' && c.values.some((v) => v !== null && (v < min || v > max))) {
      ctx.addIssue({ code: 'custom', path: ['columns', i, 'values'], message: 'value outside the physical range' });
    }
    if (c.values.length !== s.timeS.length) {
      ctx.addIssue({ code: 'custom', path: ['columns', i, 'values'], message: 'length differs from timeS' });
    }
    if (c.unit !== QUANTITY_UNITS[c.quantity]) {
      ctx.addIssue({ code: 'custom', path: ['columns', i, 'unit'], message: `${c.quantity} must be in ${QUANTITY_UNITS[c.quantity]}` });
    }
  });
});
export type TimeSeries = z.infer<typeof timeSeriesSchema>;
