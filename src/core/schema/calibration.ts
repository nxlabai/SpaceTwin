import { z } from 'zod';
import { checkRange, experimentIdSchema, idSchema, nonNegative, provenanceSchema, quantitySchema, semverSchema, timed } from './common.ts';

const errorSchema = z.strictObject({ mae: nonNegative, rmse: nonNegative }).superRefine((e, ctx) => {
  // RMSE >= MAE always holds; the tolerance covers rounding when errors are all equal.
  if (e.rmse < e.mae * (1 - 1e-9)) ctx.addIssue({ code: 'custom', message: 'RMSE cannot be below MAE' });
});

/** One calibration: what was fitted, on which data, and the error on data not used for fitting. */
export const calibrationRecordSchema = z.strictObject({
  schemaVersion: semverSchema,
  calibrationId: idSchema,
  experimentId: experimentIdSchema,
  modelVersion: semverSchema,
  observation: provenanceSchema,
  fitWindow: timed({}),
  holdoutWindow: timed({}),
  parameters: z.array(z.strictObject({ id: idSchema, unit: z.string().min(1), before: z.number(), after: z.number() })).min(1),
  holdoutMetrics: z.array(z.strictObject({
    quantity: quantitySchema, unit: z.string().min(1), n: z.int().positive(), before: errorSchema, after: errorSchema,
  })).min(1),
}).superRefine((c, ctx) => {
  checkRange(c.fitWindow, ctx, ['fitWindow']);
  checkRange(c.holdoutWindow, ctx, ['holdoutWindow']);
  if (c.fitWindow.startS < c.holdoutWindow.endS && c.holdoutWindow.startS < c.fitWindow.endS) {
    ctx.addIssue({ code: 'custom', path: ['holdoutWindow'], message: 'holdout overlaps the fit window' });
  }
  if (c.observation.origin !== 'measured' && c.observation.origin !== 'synthetic') {
    ctx.addIssue({ code: 'custom', path: ['observation'], message: 'observations must be measured or synthetic' });
  }
});
export type CalibrationRecord = z.infer<typeof calibrationRecordSchema>;
