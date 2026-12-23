import { z } from 'zod';
import type { FloorPlan } from '../core/schema/index.ts';

/** What `cad:convert` writes beside the DXF. A DXF made from a DWG keeps the identity of the DWG. */
export const conversionSchema = z.object({
  source: z.object({ version: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  converter: z.object({ name: z.string().min(1), version: z.string().min(1) }),
});
export type Conversion = z.infer<typeof conversionSchema>;

export const sourceOfConversion = ({ source, converter }: Conversion, profileId: string): NonNullable<FloorPlan['source']> => (
  { format: 'dwg', version: source.version, sha256: source.sha256, converter: { name: converter.name, version: converter.version }, profileId }
);
