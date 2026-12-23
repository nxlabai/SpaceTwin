import { z } from 'zod';
import { idSchema, nonNegative, pointSchema, positive, timestampSchema } from './common.ts';

const targets = z.array(idSchema).min(1);
const lineSchema = z.array(pointSchema).min(2);
const nameSchema = z.strictObject({ ko: z.string().min(1), en: z.string().min(1).optional() });
const rotation = z.number().min(-360).max(360);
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
    name: nameSchema.optional(),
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
  /** Only what is given changes. `swing: null` makes a door slide. */
  z.strictObject({
    type: z.literal('describe-opening'), target: idSchema, heightM: positive.optional(), sillHeightM: nonNegative.optional(),
    swing: z.strictObject({ hinge: z.enum(['start', 'end', 'both']), side: z.enum(['left', 'right', 'both']) }).nullable().optional(),
  }),
  /** Walls along an outline, which is their middle line, and the space inside. Walls that are there already are used. */
  z.strictObject({ type: z.literal('add-room'), outlineM: z.array(pointSchema).min(3), thicknessM: positive }),
  /**
   * Floor of spaces or surface of walls. With `part`, the walls of spaces as seen from inside. Null: as the use of the
   * room suggests, which is an estimate.
   */
  z.strictObject({ type: z.literal('finish'), targets, finish: idSchema.nullable(), part: z.literal('walls').optional() }),
  /** Places something from the catalogue, once or in several places. */
  z.strictObject({ type: z.literal('add-item'), model: idSchema, placesM: z.array(pointSchema).min(1), rotationDeg: rotation }),
  /** Another one of an item, for example of a machine in the drawing. */
  z.strictObject({ type: z.literal('copy-item'), target: idSchema, atM: pointSchema }),
  /**
   * Only what is given changes, and in the same way for all items. `atM` says where the first one stands afterwards,
   * and the others move along with it.
   */
  z.strictObject({
    type: z.literal('edit-item'), targets, atM: pointSchema.optional(), rotationDeg: rotation.optional(), name: nameSchema.nullable().optional(),
    widthM: positive.optional(), depthM: positive.optional(), heightM: positive.optional(),
    /** Height of its lower side above the floor. */
    baseM: nonNegative.optional(), fluxLm: positive.optional(), colourK: positive.optional(),
  }),
  /** Holds for every placement of a block, as `classify` does. */
  z.strictObject({ type: z.literal('block-height'), definitionId: z.string().min(1), heightM: positive }),
  z.strictObject({ type: z.literal('remove-item'), targets }),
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
