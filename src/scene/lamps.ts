import type { Region } from '../core/geometry.ts';
import { USUAL_LIGHT, mountM } from '../core/item-model.ts';
import type { FloorPlan } from '../core/schema/index.ts';
import { MeshBuilder } from './mesh.ts';

/** Colour of a white surface under a glowing body of some temperatures, in linear values. */
const GLOWING: readonly (readonly [kelvin: number, r: number, g: number, b: number])[] = [
  [1800, 1, 0.22, 0.01], [2700, 1, 0.39, 0.1], [3000, 1, 0.46, 0.15], [4000, 1, 0.64, 0.37], [5000, 1, 0.77, 0.62], [6500, 1, 0.99, 0.96], [10000, 0.6, 0.73, 1],
];
/** The eye gets used to the colour of a light, so only a part of it is shown. */
const SHOWN = 0.4;

/** Colour of a lamp's light in the picture, as linear values with a brightness of 1. */
export const tintOf = (kelvin: number): readonly [number, number, number] => {
  const k = Math.min(10000, Math.max(1800, kelvin));
  const i = Math.max(1, GLOWING.findIndex(([t]) => t >= k));
  const [from, to] = [GLOWING[i - 1] ?? GLOWING[0], GLOWING[i] ?? GLOWING[0]];
  if (!from || !to) return [1, 1, 1];
  const share = (k - from[0]) / (to[0] - from[0] || 1);
  const [r, g, b] = [1, 2, 3].map((c) => 1 + SHOWN * ((from[c] ?? 1) + ((to[c] ?? 1) - (from[c] ?? 1)) * share - 1)) as [number, number, number];
  const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / bright, g / bright, b / bright];
};

/** Floor that the same lamps light. */
export interface Glow {
  /** Corners of its triangles, x and y. */
  readonly floor: Float32Array;
  /** For each lamp x, y, height above the floor and luminous flux. */
  readonly lamps: Float32Array;
  /** Colour of each lamp's light. */
  readonly tints: Float32Array;
}

/** Spaces with their lamps. Light also reaches spaces that no wall keeps apart, or it would end at a line on the floor. */
export const glowsOf = (plan: FloorPlan): Glow[] => {
  const spaces = plan.spaces.filter((s) => s.status !== 'rejected');
  const head = new Map(spaces.map((s) => [s.id, s.id]));
  const find = (id: string): string => {
    let at = id;
    while (head.get(at) !== at) at = head.get(at) ?? at;
    return at;
  };
  for (const { joins: [a, b], status } of [...plan.virtualBoundaries, ...plan.openings.filter((o) => o.kind === 'open')]) {
    if (status !== 'rejected' && head.has(a) && head.has(b)) head.set(find(a), find(b));
  }
  const rooms = new Map(plan.spaces.map((s) => [s.id, s]));
  const lit = new Map<string, FloorPlan['items'][number][]>();
  for (const item of plan.items) {
    if (item.category !== 'lighting' || item.status === 'rejected' || !head.has(item.spaceId)) continue;
    const zone = find(item.spaceId);
    const own = lit.get(zone);
    if (own) own.push(item);
    else lit.set(zone, [item]);
  }
  return [...lit].map(([zone, items]) => {
    const mesh = new MeshBuilder();
    for (const s of spaces) if (find(s.id) === zone) mesh.flat([s.outlineM, ...s.holesM ?? []] satisfies Region, 0, 'ground');
    const { position } = mesh.build();
    return {
      floor: position.filter((_, i) => i % 3 !== 2),
      // The light comes from the middle of the lamp, and never from the floor itself.
      lamps: Float32Array.from(items.flatMap((i) => [i.positionM[0], i.positionM[1], Math.max(0.3, mountM(i, rooms.get(i.spaceId)) + i.heightM.value / 2), i.light?.fluxLm.value ?? USUAL_LIGHT.fluxLm])),
      tints: Float32Array.from(items.flatMap((i) => tintOf(i.light?.colourK.value ?? USUAL_LIGHT.colourK))),
    };
  });
};
