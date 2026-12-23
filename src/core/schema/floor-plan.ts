import { z } from 'zod';
import { areaWithHolesM2, sharedAreaM2 } from '../geometry.ts';
import type { Point } from '../geometry.ts';
import {
  OUTDOOR, idSchema, nonNegative, outlineIssues, outlineSchema, outlineSlackM2, pointSchema, positionSchema, positive, quantitySchema,
  semverSchema,
} from './common.ts';
import { editSchema } from './edits.ts';

/** English names are optional: most drawings carry Korean names only. */
const planLabelSchema = z.strictObject({ ko: z.string().min(1), en: z.string().min(1).optional() });

/**
 * A value together with where it comes from. The interface must mark `assumed` values as estimates,
 * and the shape of the data makes it impossible to pass one off as a drawing value.
 */
const sourced = <T extends z.ZodType>(value: T) => z.discriminatedUnion('basis', [
  /** `sourceRef`: handles from the outermost insert down to the object in the drawing. */
  z.strictObject({ basis: z.literal('cad'), value, sourceRef: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ basis: z.literal('user'), value }),
  /** `rule`: how the value was estimated. */
  z.strictObject({ basis: z.literal('assumed'), value, rule: z.string().min(1) }),
]);

/** `auto`: recognised, not yet checked. `rejected`: the user excluded it. */
const status = z.enum(['auto', 'confirmed', 'edited', 'rejected']);
const sourceRef = z.array(z.string().min(1)).min(1).optional();
const segmentSchema = z.tuple([pointSchema, pointSchema]);
const element = <S extends z.ZodRawShape>(shape: S) => z.strictObject({ id: idSchema, status, sourceRef, ...shape });

const cadSourceSchema = z.strictObject({
  format: z.enum(['dwg', 'dxf']),
  /** Version string of the drawing, such as AC1032. */
  version: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  converter: z.strictObject({ name: z.string().min(1), version: z.string().min(1) }).optional(),
  /** Classification rules used for recognition. */
  profileId: idSchema,
});

/** plan point (m) = rotation x (drawing point x metresPerUnit - origin) */
const transformSchema = z.strictObject({ metresPerUnit: positive, originM: pointSchema, rotationDeg: z.number().min(-360).max(360) });
export type PlanTransform = z.infer<typeof transformSchema>;

const turn = ([x, y]: Point, degrees: number): Point => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [c * x - s * y, s * x + c * y];
};
export const drawingToPlan = (t: PlanTransform, [x, y]: Point): Point =>
  turn([x * t.metresPerUnit - t.originM[0], y * t.metresPerUnit - t.originM[1]], t.rotationDeg);
export const planToDrawing = (t: PlanTransform, point: Point): Point => {
  const [x, y] = turn(point, -t.rotationDeg);
  return [(x + t.originM[0]) / t.metresPerUnit, (y + t.originM[1]) / t.metresPerUnit];
};

const spaceSchema = element({
  /** Room number in the drawing. Unique within a level when present. */
  number: z.string().min(1).optional(),
  name: planLabelSchema,
  /** Open string, as `Zone.zoneType`. */
  spaceType: idSchema,
  /** Inner face of the walls. */
  outlineM: outlineSchema,
  holesM: z.array(outlineSchema).optional(),
  /** Area written in the drawing. Often measured to other lines than `outlineM`, so never used for calculation. */
  statedAreaM2: positive.optional(),
  ceilingHeightM: sourced(positive),
  floorFinish: sourced(idSchema),
  /** Surface of the walls as seen from inside. Without it, each wall shows its own. */
  wallFinish: sourced(idSchema).optional(),
  /** Set when several spaces are calculated as one zone: the space that stands for all of them. */
  zoneId: idSchema.optional(),
});
export type Space = z.infer<typeof spaceSchema>;
/** Net floor area, always derived from the outline. */
export const spaceAreaM2 = (space: Space): number => areaWithHolesM2(space.outlineM, space.holesM);

const wallSchema = element({
  axisM: segmentSchema,
  thicknessM: sourced(positive),
  heightM: sourced(positive),
  /** Open string, such as partition, exterior, glass or panel. */
  wallType: idSchema,
  finish: sourced(idSchema),
});

const columnSchema = element({
  outlineM: outlineSchema,
  heightM: sourced(positive),
  /** Whether the space around the column loses this floor area. */
  deducted: z.boolean(),
});

const planOpeningSchema = element({
  kind: z.enum(['door', 'window', 'shutter', 'open']),
  wallId: idSchema,
  /** Two spaces, or one space and "outdoor". */
  joins: z.tuple([idSchema, idSchema]),
  /** From jamb to jamb along the wall; its length is the clear width. */
  spanM: segmentSchema,
  heightM: sourced(positive),
  sillHeightM: sourced(nonNegative),
  /** Leaf of a hinged door: the jamb it hangs on and the side of `spanM` it opens to. */
  swing: z.strictObject({ hinge: z.enum(['start', 'end', 'both']), side: z.enum(['left', 'right', 'both']) }).optional(),
});

/** Line that divides an open-plan area where the drawing has no wall. */
const virtualBoundarySchema = element({ lineM: z.array(pointSchema).min(2), joins: z.tuple([idSchema, idSchema]) });

const itemSchema = element({
  category: z.enum(['furniture', 'fixture', 'equipment', 'lighting']),
  /** Same for every placement of one CAD block, so that a decision about it applies to all. */
  definitionId: z.string().min(1),
  /** 3D model to show; without one the outline is raised to `heightM`. */
  model: idSchema.optional(),
  spaceId: idSchema,
  positionM: positionSchema,
  rotationDeg: z.number().min(-360).max(360),
  mirrored: z.boolean(),
  widthM: positive,
  depthM: positive,
  heightM: sourced(positive),
  /** Given by the user, such as the name of a machine. Shown as a label. */
  name: planLabelSchema.optional(),
  /** Light a lamp gives. Drawings do not hold it. */
  light: z.strictObject({ fluxLm: sourced(positive), colourK: sourced(positive) }).optional(),
});

/**
 * What the items of one definition look like from above, as drawn. Coordinates start in the middle of the item, x along
 * its width. A plan drawing says nothing about heights, so there are none here: `itemModel` estimates them.
 */
const itemShapeSchema = z.strictObject({
  definitionId: z.string().min(1),
  /** Size of the placement it was read from. Others are scaled to their own. */
  widthM: positive,
  depthM: positive,
  /** Separate things drawn as one item, such as a table and its chairs, each with the areas its inner lines enclose. */
  bodies: z.array(z.strictObject({ outlineM: outlineSchema, cellsM: z.array(outlineSchema) })).min(1),
});
export type ItemShape = z.infer<typeof itemShapeSchema>;

const planSensorSchema = element({ spaceId: idSchema, quantities: z.array(quantitySchema).min(1), positionM: positionSchema });

/** One storey as drawn: what the 2D and 3D views show and what physical zones are derived from. */
export const floorPlanSchema = z.strictObject({
  schemaVersion: semverSchema,
  id: idSchema,
  /** Absent for plans drawn by hand. */
  source: cadSourceSchema.optional(),
  transform: transformSchema.optional(),
  level: z.strictObject({ id: idSchema, name: planLabelSchema, elevationM: z.number() }),
  spaces: z.array(spaceSchema),
  walls: z.array(wallSchema),
  columns: z.array(columnSchema),
  openings: z.array(planOpeningSchema),
  virtualBoundaries: z.array(virtualBoundarySchema),
  items: z.array(itemSchema),
  /** Absent in files from before 0.4.0. Items are then drawn as plain rectangles. */
  shapes: z.array(itemShapeSchema).optional(),
  sensors: z.array(planSensorSchema),
  /** Already contained in the elements above. */
  edits: z.array(editSchema),
}).superRefine((plan, ctx) => {
  const issue = (message: string, path: PropertyKey[]) => ctx.addIssue({ code: 'custom', message, path });
  if ((plan.source === undefined) !== (plan.transform === undefined)) issue('source and transform belong together', ['transform']);

  const groups = ['spaces', 'walls', 'columns', 'openings', 'virtualBoundaries', 'items', 'sensors'] as const;
  const seen = new Set<string>([OUTDOOR]);
  const retired = new Set(plan.edits.flatMap((e) => e.deleted));
  for (const group of groups) {
    plan[group].forEach(({ id }, i) => {
      if (seen.has(id)) issue(id === OUTDOOR ? '"outdoor" is reserved' : `duplicate id: ${id}`, [group, i, 'id']);
      // An experiment may still refer to the deleted element.
      if (retired.has(id)) issue(`id was deleted and cannot be used again: ${id}`, [group, i, 'id']);
      seen.add(id);
    });
  }

  const definitions = new Set<string>();
  plan.shapes?.forEach(({ definitionId }, i) => {
    if (definitions.has(definitionId)) issue(`duplicate shape: ${definitionId}`, ['shapes', i, 'definitionId']);
    definitions.add(definitionId);
  });

  const spaces = new Map(plan.spaces.map((s) => [s.id, s]));
  const walls = new Set(plan.walls.map((w) => w.id));
  const numbers = new Set<string>();
  plan.spaces.forEach((s, i) => {
    for (const message of outlineIssues(s.outlineM, s.holesM)) issue(message, ['spaces', i, 'outlineM']);
    if (s.number !== undefined && numbers.has(s.number)) issue(`duplicate room number: ${s.number}`, ['spaces', i, 'number']);
    if (s.number !== undefined) numbers.add(s.number);
    if (s.zoneId === undefined) return;
    const target = spaces.get(s.zoneId);
    if (!target) issue(`unknown space: ${s.zoneId}`, ['spaces', i, 'zoneId']);
    else if (target === s || target.zoneId !== undefined) issue('zoneId must name a space that stands for itself', ['spaces', i, 'zoneId']);
  });

  const boxes = plan.spaces.map((s) => {
    const [xs, ys] = [s.outlineM.map((p) => p[0]), s.outlineM.map((p) => p[1])];
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  });
  plan.spaces.forEach((s, i) => {
    plan.spaces.slice(i + 1).forEach((other, k) => {
      const [a, b] = [boxes[i], boxes[i + 1 + k]];
      if (!a || !b || s.status === 'rejected' || other.status === 'rejected') return;
      if (a.minX >= b.maxX || b.minX >= a.maxX || a.minY >= b.maxY || b.minY >= a.maxY) return;
      const shared = sharedAreaM2([s.outlineM, ...(s.holesM ?? [])], [other.outlineM, ...(other.holesM ?? [])]);
      if (shared > Math.min(outlineSlackM2(s.outlineM), outlineSlackM2(other.outlineM))) issue(`overlaps ${other.id}`, ['spaces', i, 'outlineM']);
    });
  });

  const checkSpace = (id: string, path: PropertyKey[]) => {
    if (!spaces.has(id)) issue(`unknown space: ${id}`, path);
  };
  const checkJoins = (joins: readonly [string, string], path: PropertyKey[]) => {
    if (joins[0] === joins[1]) issue('must join two different spaces', path);
    for (const id of joins) if (id !== OUTDOOR) checkSpace(id, path);
  };
  plan.openings.forEach((o, i) => {
    if (!walls.has(o.wallId)) issue(`unknown wall: ${o.wallId}`, ['openings', i, 'wallId']);
    checkJoins(o.joins, ['openings', i, 'joins']);
  });
  plan.virtualBoundaries.forEach((v, i) => { checkJoins(v.joins, ['virtualBoundaries', i, 'joins']); });
  plan.items.forEach((item, i) => {
    checkSpace(item.spaceId, ['items', i, 'spaceId']);
    if (item.light && item.category !== 'lighting') issue('only lamps give light', ['items', i, 'light']);
  });
  plan.sensors.forEach((sensor, i) => { checkSpace(sensor.spaceId, ['sensors', i, 'spaceId']); });
});
export type FloorPlan = z.infer<typeof floorPlanSchema>;
