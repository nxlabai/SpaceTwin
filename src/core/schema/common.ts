import { z } from 'zod';
import { perimeterM, polygonAreaM2, sharedAreaM2 } from '../geometry.ts';
import type { Point } from '../geometry.ts';

/** Reserved space id for ambient air: a boundary condition, never a computed zone. */
export const OUTDOOR = 'outdoor';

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
/** Outlines traced from the same line may differ by this much without counting as an error. */
const OUTLINE_TOLERANCE_M = 0.001;
export const outlineSlackM2 = (outline: readonly Point[]): number => OUTLINE_TOLERANCE_M * perimeterM(outline);

/** Problems that make the area of an outline meaningless. */
export const outlineIssues = (outline: readonly Point[], holes: readonly (readonly Point[])[] = []): string[] => {
  const area = polygonAreaM2(outline);
  if (area <= 0) return ['footprint has no area'];
  // A self-crossing outline covers another area than the shoelace formula gives.
  if (Math.abs(sharedAreaM2([outline], [outline]) - area) > outlineSlackM2(outline)) return ['outline crosses itself'];
  const issues: string[] = [];
  holes.forEach((hole, i) => {
    if (sharedAreaM2([hole], [outline]) < polygonAreaM2(hole) - outlineSlackM2(hole)) issues.push('hole reaches outside the outline');
    if (holes.slice(i + 1).some((other) => sharedAreaM2([hole], [other]) > outlineSlackM2(hole))) issues.push('holes overlap');
  });
  return issues;
};

export const positive = z.number().positive();
export const nonNegative = z.number().nonnegative();
export const fraction = z.number().min(0).max(1);
export const percent = z.number().min(0).max(100);

/** Canonical quantities and the only unit each may be stored in. */
export const QUANTITY_UNITS = {
  temperature: '°C',
  relativeHumidity: '%',
  humidityRatio: 'kg/kg',
  pm25: 'µg/m³',
  pm10: 'µg/m³',
  co2: 'ppm',
  tvoc: 'µg/m³',
} as const;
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
