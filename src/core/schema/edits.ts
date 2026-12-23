import { z } from 'zod';
import { idSchema, pointSchema, positive, timestampSchema } from './common.ts';

const targets = z.array(idSchema).min(1);
const lineSchema = z.array(pointSchema).min(2);
const itemCategorySchema = z.enum(['furniture', 'fixture', 'equipment', 'lighting']);

/**
 * What the user did, not what came out of it. The same commands are applied again when the drawing is recognised
 * with other rules or replaced by a revision, so they name elements by id and places by coordinates of the plan.
 */
export const editCommandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('status'), targets, status: z.enum(['auto', 'confirmed', 'rejected']) }),
  /** Only what is given changes. `number: null` takes the room number away. */
  z.strictObject({
    type: z.literal('describe'), target: idSchema, number: z.string().min(1).nullable().optional(),
    name: z.strictObject({ ko: z.string().min(1), en: z.string().min(1).optional() }).optional(),
    spaceType: idSchema.optional(), ceilingHeightM: positive.optional(),
  }),
  /** Divides a space along a line. Ends inside the space are extended to its outline. */
  z.strictObject({ type: z.literal('split'), target: idSchema, lineM: lineSchema }),
  /** Joins spaces that touch. Elements between them, such as a virtual boundary, go. */
  z.strictObject({ type: z.literal('merge'), targets: z.array(idSchema).min(2) }),
  /** Spaces behind walls that count as one area and are calculated as one zone. */
  z.strictObject({ type: z.literal('group'), targets: z.array(idSchema).min(2) }),
  z.strictObject({ type: z.literal('ungroup'), targets }),
  /** Divides open spaces along an outline and groups what lies inside it. */
  z.strictObject({ type: z.literal('fit'), outlineM: z.array(pointSchema).min(3) }),
  /** Free floor inside an outline: walls, columns and other spaces are left out. */
  z.strictObject({ type: z.literal('add-space'), outlineM: z.array(pointSchema).min(3) }),
  z.strictObject({ type: z.literal('add-wall'), lineM: z.tuple([pointSchema, pointSchema]), thicknessM: positive }),
  /** Spaces that only this wall kept apart become one. */
  z.strictObject({ type: z.literal('remove-wall'), target: idSchema }),
  /** In the wall nearest to a place. */
  z.strictObject({ type: z.literal('add-opening'), kind: z.enum(['door', 'window', 'shutter', 'open']), atM: pointSchema, widthM: positive }),
  z.strictObject({ type: z.literal('remove-opening'), target: idSchema }),
  /** Holds for every placement of a block. Null: neither furniture nor equipment. */
  z.strictObject({ type: z.literal('classify'), definitionId: z.string().min(1), category: itemCategorySchema.nullable() }),
  /** The user looked at something the recognition was unsure about and found it in order. */
  z.strictObject({ type: z.literal('dismiss'), code: idSchema, atM: pointSchema }),
]);
export type EditCommand = z.infer<typeof editCommandSchema>;

/** One change by the user. */
export const editSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  command: editCommandSchema,
  /** Elements it made and where, so that each gets the same id when the command is applied again. */
  created: z.array(z.strictObject({ id: idSchema, atM: pointSchema })),
  /** Never used again: an experiment may still refer to them. */
  deleted: z.array(idSchema),
});
export type Edit = z.infer<typeof editSchema>;
