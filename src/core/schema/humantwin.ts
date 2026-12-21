import { z } from 'zod';
import { nonNegative, pseudonymSchema, quantitySchema, semverSchema, timestampSchema } from './common.ts';
import { exposureSummarySchema, occupantSchema } from './occupant.ts';
import { timeSeriesSchema } from './series.ts';

/** SpaceTwin -> HumanTwin. */
export const spaceTwinExportSchema = z.strictObject({
  interfaceVersion: semverSchema,
  createdAt: timestampSchema,
  /** Wall-clock instant of timeS = 0 in every series below. */
  timeOrigin: timestampSchema,
  occupant: occupantSchema,
  environment: timeSeriesSchema,
  forecast: timeSeriesSchema.optional(),
  exposure: exposureSummarySchema,
}).superRefine((d, ctx) => {
  if (d.occupant.pseudonymId !== d.exposure.pseudonymId) {
    ctx.addIssue({ code: 'custom', path: ['exposure', 'pseudonymId'], message: 'exposure belongs to another person' });
  }
});
export type SpaceTwinExport = z.infer<typeof spaceTwinExportSchema>;

const measurement = z.strictObject({
  observedAt: timestampSchema, item: z.string().min(1), value: z.number(), unit: z.string().min(1),
});

/**
 * HumanTwin -> SpaceTwin. Proposed contract: HumanTwin v0.3.0 has no API and holds no
 * individual data. Strict objects make unknown fields, such as direct identifiers, an error.
 */
export const humanTwinRecordSchema = z.strictObject({
  interfaceVersion: semverSchema,
  dataClass: z.enum(['mock', 'deidentified-research']),
  pseudonymId: pseudonymSchema,
  genotypes: z.array(z.strictObject({
    gene: z.string().min(1),
    variant: z.string().min(1),
    zygosity: z.enum(['wild-type', 'heterozygous', 'homozygous-variant', 'not-called']),
    method: z.string().min(1),
  })).optional(),
  physiology: z.array(measurement).optional(),
  biomarkers: z.array(measurement).optional(),
  skin: z.array(measurement).optional(),
  symptoms: z.array(measurement).optional(),
  history: z.array(z.strictObject({
    category: z.enum(['lifestyle', 'treatment']), startedAt: timestampSchema, endedAt: timestampSchema.optional(), item: z.string().min(1),
  })).optional(),
  sensitivity: z.array(z.strictObject({
    quantity: quantitySchema, coefficient: nonNegative, unit: z.string().min(1), basis: z.enum(['assumed', 'estimated']), note: z.string().optional(),
  })).optional(),
});
export type HumanTwinRecord = z.infer<typeof humanTwinRecordSchema>;
