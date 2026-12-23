import { z } from 'zod';
import { idSchema, positive } from '../../core/schema/common.ts';

/** What a layer or block means. `boundary` holds area outlines the designer drew; they are compared, never used. */
export const CATEGORIES = [
  'wall', 'column', 'door', 'window', 'shutter', 'furniture', 'fixture', 'equipment', 'lighting', 'room-tag', 'boundary', 'ignore',
] as const;
export type Category = (typeof CATEGORIES)[number];
const category = z.enum(CATEGORIES);

const pattern = z.string().min(1).max(500).refine((text) => {
  try {
    return new RegExp(text, 'iu') instanceof RegExp;
  } catch {
    return false;
  }
}, 'not a valid pattern');

/** Rules that turn the names in one office's drawings into categories. Names of real drawings stay out of the repository. */
export const profileSchema = z.strictObject({
  id: idSchema,
  /**
   * Tested in order against the layer name without its reference prefix; the first match counts.
   * With `reference` the rule holds only for drawings bound under a matching prefix, such as `X-SITE$0$`.
   */
  layers: z.array(z.strictObject({ match: pattern, reference: pattern.optional(), category })),
  /** Decisions about single block definitions, by shape hash. They win over the layer. */
  blocks: z.array(z.strictObject({ definition: z.string().regex(/^shape:[0-9a-f]{16}$/), category, model: idSchema.optional() })),
  labels: z.strictObject({
    /** Room number. */
    number: pattern,
    /** Ceiling height; group 1 is the number, in millimetres or metres. */
    ceiling: pattern,
    /** Area; group 1 is the number in square metres. */
    area: pattern,
    /** Width and height of an opening; groups 1 and 2, in millimetres. */
    openingSize: pattern,
  }),
  limitsM: z.strictObject({
    wallThickness: z.tuple([positive, positive]),
    /** Largest spacing of the lines inside one layered wall. */
    wallLayer: positive,
    /** Gaps up to this width are drawing errors and are closed. */
    snap: positive,
    openingWidth: z.tuple([positive, positive]),
    /** Two named rooms are divided where the opening between them is not wider than this. */
    neck: positive,
    /** Farthest a wall face may lie behind the end of a door leaf. */
    doorFrame: positive,
    columnSize: positive,
    itemSize: positive,
  }),
  minSpaceM2: positive,
  /** Closed cells up to this size without a name or a door are shafts and column casings, not rooms. */
  maxCavityM2: positive,
  /** Used where the drawing has no value. Every use is marked as assumed. */
  assumed: z.strictObject({
    ceilingHeightM: positive, wallThicknessM: positive, doorHeightM: positive, windowHeightM: positive, windowSillM: positive,
    itemHeightM: z.strictObject({ furniture: positive, fixture: positive, equipment: positive, lighting: positive }),
    floorFinish: idSchema, wallFinish: idSchema,
  }),
});
export type Profile = z.infer<typeof profileSchema>;
export type ProfileInput = z.input<typeof profileSchema>;
