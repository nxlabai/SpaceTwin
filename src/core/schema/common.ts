import { z } from 'zod';

export { OUTDOOR, outlineIssues, outlineSlackM2 } from '../outline.ts';
export { QUANTITY_UNITS } from '../quantities.ts';

export const idSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/);
export const pseudonymSchema = z.string().regex(/^P-[A-Z0-9]{4,16}$/, 'use a pseudonym such as P-A001');
export const experimentIdSchema = z.string().regex(/^EXP-\d{8}-\d{4}$/);
export const semverSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
export const timestampSchema = z.iso.datetime({ offset: true });
export const labelSchema = z.strictObject({ ko: z.string().min(1), en: z.string().min(1) });
/** x, y, z in metres in the building frame; z is height above the zone floor. */
export const positionSchema = z.tuple([z.number(), z.number(), z.number().nonnegative()]);

export const pointSchema = z.tuple([z.number(), z.number()]);
/** Corners in metres, in either direction. The last corner joins the first; do not repeat it. */
export const outlineSchema = z.array(pointSchema).min(3);
export const positive = z.number().positive();
export const nonNegative = z.number().nonnegative();
export const fraction = z.number().min(0).max(1);
export const percent = z.number().min(0).max(100);

export const quantitySchema = z.enum(
  ['temperature', 'relativeHumidity', 'humidityRatio', 'pm25', 'pm10', 'co2', 'tvoc'],
);
export type Quantity = z.infer<typeof quantitySchema>;

const timeRangeShape = { startS: nonNegative, endS: positive };
/** Adds a half-open interval [startS, endS) in seconds of simulated time to an object. */
export const timed = <S extends z.ZodRawShape>(shape: S) =>
  z.strictObject({ ...timeRangeShape, ...shape });
export const checkRange = (
  v: { startS: number; endS: number }, ctx: z.RefinementCtx, path: PropertyKey[] = [],
) => {
  if (v.endS <= v.startS) ctx.addIssue({ code: 'custom', path, message: 'endS must be after startS' });
};

/**
 * Where numbers come from. The interface must show `origin`, and only `measured`
 * may ever be presented as an observation.
 */
export const provenanceSchema = z.strictObject({
  origin: z.enum(['simulated', 'forecast', 'synthetic', 'measured']),
  source: z.string().min(1),
  quality: z.enum(['good', 'suspect', 'bad', 'unknown']),
  modelVersion: semverSchema.optional(),
}).superRefine((p, ctx) => {
  if ((p.origin === 'simulated' || p.origin === 'forecast') && !p.modelVersion) {
    ctx.addIssue({ code: 'custom', path: ['modelVersion'], message: 'model output needs a modelVersion' });
  }
});
export type Provenance = z.infer<typeof provenanceSchema>;
