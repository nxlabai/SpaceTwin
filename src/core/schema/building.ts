import { z } from 'zod';
import { areaWithHolesM2 } from '../geometry.ts';
import {
  OUTDOOR, fraction, idSchema, labelSchema, nonNegative, outlineIssues, outlineSchema, positionSchema, positive, quantitySchema, semverSchema,
} from './common.ts';

const zoneSchema = z.strictObject({
  id: idSchema,
  name: labelSchema,
  /** Open string: new building types add zone types without a schema change. */
  zoneType: idSchema,
  footprintM: outlineSchema,
  /** Areas inside the footprint that belong to other rooms or shafts. */
  holesM: z.array(outlineSchema).optional(),
  /** Storey, for buildings with more than one. */
  levelId: idSchema.optional(),
  floorElevationM: z.number(),
  ceilingHeightM: positive,
  /** Overrides footprint area x height, for example to subtract furniture. */
  airVolumeM3: positive.optional(),
  /** Effective heat capacity of air, furniture and the active wall layer. */
  heatCapacityJPerK: positive,
});
export type Zone = z.infer<typeof zoneSchema>;
export const zoneAreaM2 = (zone: Zone): number => areaWithHolesM2(zone.footprintM, zone.holesM);
export const zoneVolumeM3 = (zone: Zone): number => zone.airVolumeM3 ?? zoneAreaM2(zone) * zone.ceilingHeightM;

/**
 * Air exchange through an opening when fully open. `netM3PerH` runs from -> to;
 * `exchangeM3PerH` flows both ways at once. A pressure-driven variant can be added
 * to this union without changing the rest of the model.
 */
const flowSchema = z.discriminatedUnion('model', [
  z.strictObject({ model: z.literal('prescribed'), netM3PerH: z.number(), exchangeM3PerH: nonNegative }),
]);

const openingSchema = z.strictObject({
  id: idSchema,
  /** `open` has no leaf: a passage, or the boundary between two parts of an open-plan room. */
  kind: z.enum(['door', 'window', 'leak', 'duct', 'open']),
  from: idSchema,
  to: idSchema,
  areaM2: positive,
  openFraction: fraction,
  positionM: positionSchema,
  flow: flowSchema,
});

const surfaceSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['wall', 'window', 'roof', 'floor']),
  zoneId: idSchema,
  /** Another zone, or "outdoor". */
  adjacentTo: idSchema,
  areaM2: positive,
  uValueWPerM2K: nonNegative,
});

const device = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) => z.strictObject({
  id: idSchema, kind: z.literal(kind), zoneId: idSchema, positionM: positionSchema, ratedPowerW: nonNegative, ...shape,
});
const deviceSchema = z.discriminatedUnion('kind', [
  device('ventilator', {
    supplyM3PerH: nonNegative, exhaustM3PerH: nonNegative,
    pm25FilterEfficiency: fraction, pm10FilterEfficiency: fraction,
    heatRecovery: fraction, moistureRecovery: fraction,
  }),
  device('exhaust-fan', { exhaustM3PerH: nonNegative }),
  device('purifier', { cadrPm25M3PerH: nonNegative, cadrPm10M3PerH: nonNegative }),
  device('humidifier', { outputKgPerH: nonNegative }),
  device('dehumidifier', { removalKgPerH: nonNegative }),
  device('hvac', { heatingW: nonNegative, coolingW: nonNegative }),
]);

const sensorSchema = z.strictObject({
  id: idSchema,
  zoneId: idSchema,
  quantities: z.array(quantitySchema).min(1),
  positionM: positionSchema,
  adapter: z.enum(['virtual', 'file', 'mqtt', 'rest']),
});

export const buildingSchema = z.strictObject({
  schemaVersion: semverSchema,
  id: idSchema,
  name: labelSchema,
  buildingType: idSchema,
  zones: z.array(zoneSchema).min(1),
  openings: z.array(openingSchema),
  surfaces: z.array(surfaceSchema),
  devices: z.array(deviceSchema),
  sensors: z.array(sensorSchema),
}).superRefine((b, ctx) => {
  const issue = (message: string, path: PropertyKey[]) => ctx.addIssue({ code: 'custom', message, path });
  const zones = new Set(b.zones.map((z) => z.id));
  const spaces = new Set([...zones, OUTDOOR]);

  const seen = new Set<string>();
  for (const { id } of [...b.zones, ...b.openings, ...b.surfaces, ...b.devices, ...b.sensors]) {
    if (id === OUTDOOR) issue('"outdoor" is reserved', []);
    if (seen.has(id)) issue(`duplicate id: ${id}`, []);
    seen.add(id);
  }
  b.zones.forEach((z, i) => {
    for (const message of outlineIssues(z.footprintM, z.holesM)) issue(message, ['zones', i, 'footprintM']);
    if ((z.airVolumeM3 ?? 0) > zoneAreaM2(z) * z.ceilingHeightM * (1 + 1e-9)) {
      issue('air volume exceeds the room volume', ['zones', i, 'airVolumeM3']);
    }
  });
  b.openings.forEach((o, i) => {
    for (const end of ['from', 'to'] as const) {
      if (!spaces.has(o[end])) issue(`unknown zone: ${o[end]}`, ['openings', i, end]);
    }
    if (o.from === o.to) issue('opening must join two different spaces', ['openings', i]);
  });
  b.surfaces.forEach((s, i) => {
    if (!zones.has(s.zoneId)) issue(`unknown zone: ${s.zoneId}`, ['surfaces', i, 'zoneId']);
    if (!spaces.has(s.adjacentTo)) issue(`unknown zone: ${s.adjacentTo}`, ['surfaces', i, 'adjacentTo']);
    if (s.zoneId === s.adjacentTo) issue('surface must separate two different spaces', ['surfaces', i]);
  });
  for (const key of ['devices', 'sensors'] as const) {
    b[key].forEach((d, i) => {
      if (!zones.has(d.zoneId)) issue(`unknown zone: ${d.zoneId}`, [key, i, 'zoneId']);
    });
  }
});
export type Building = z.infer<typeof buildingSchema>;
