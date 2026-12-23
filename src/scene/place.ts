import { contains, labelSpot } from '../core/geometry.ts';
import type { Point, Region } from '../core/geometry.ts';
import type { FloorPlan, Space } from '../core/schema/index.ts';
import { itemRing } from './footprint.ts';

type Item = FloorPlan['items'][number];
type Footprint = Pick<Item, 'widthM' | 'depthM' | 'rotationDeg'>;

const there = <T extends { readonly status: string }>(list: readonly T[]) => list.filter((e) => e.status !== 'rejected');
const regionOf = (s: Space): Region => [s.outlineM, ...s.holesM ?? []];
const roomAt = (plan: FloorPlan, p: Point): Space | undefined => there(plan.spaces).find((s) => contains(regionOf(s), p));
const radians = (degrees: number): number => (degrees * Math.PI) / 180;
const ringOf = ({ widthM, depthM, rotationDeg }: Footprint, [x, y]: Point): Point[] => itemRing({ widthM, depthM, rotationDeg, positionM: [x, y, 0] });

/** Lines that end this near beside an item still count, so that a desk is put in line with the one next to it. */
const BESIDE_M = 0.02;
/** Sides that differ by less than this from the direction of a line count as parallel to it, as a sine. */
const PARALLEL = 0.01;

/**
 * Takes an item to the wall or the neighbour beside which the user most likely wants it: at most `reachM` along its
 * width and its depth. `moving` are the items on the plan that move, among them the item itself.
 */
export const settle = (plan: FloorPlan, item: Footprint, p: Point, reachM: number, moving: readonly string[] = []): Point => {
  const room = roomAt(plan, p);
  if (!room) return p;
  const lines = [
    ...regionOf(room),
    ...there(plan.items).filter((i) => !moving.includes(i.id) && i.spaceId === room.id && i.category !== 'lighting').map((i) => itemRing(i)),
  ].flatMap((ring) => ring.map((a, i): readonly [Point, Point] => [a, ring[(i + 1) % ring.length] ?? a]));
  const angle = radians(item.rotationDeg);
  let at = p;
  for (const [along, half, other] of [[angle, item.widthM / 2, item.depthM / 2], [angle + Math.PI / 2, item.depthM / 2, item.widthM / 2]] as const) {
    const [ux, uy] = [Math.cos(along), Math.sin(along)];
    let best: number | null = null;
    for (const [a, b] of lines) {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 0.05 || Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uy) > PARALLEL * length) continue;
      const beside = [a, b].map(([x, y]) => (y - at[1]) * ux - (x - at[0]) * uy);
      if (Math.max(...beside) < -other - BESIDE_M || Math.min(...beside) > other + BESIDE_M) continue;
      const far = (a[0] - at[0]) * ux + (a[1] - at[1]) * uy;
      for (const move of [far - half, far + half]) if (Math.abs(move) <= reachM && (best === null || Math.abs(move) < Math.abs(best))) best = move;
    }
    if (best !== null) at = [at[0] + ux * best, at[1] + uy * best];
  }
  return at;
};

/** Whether two convex outlines share more than an edge. */
const crossing = (a: readonly Point[], b: readonly Point[]): boolean => [a, b].every((ring) => ring.every((p, i) => {
  const q = ring[(i + 1) % ring.length] ?? p;
  const across = ([x, y]: Point) => (x - p[0]) * (q[1] - p[1]) - (y - p[1]) * (q[0] - p[0]);
  const [own, others] = [ring.map(across), (ring === a ? b : a).map(across)];
  const slack = 0.001 * Math.hypot(q[0] - p[0], q[1] - p[1]);
  return Math.max(...own) > Math.min(...others) + slack && Math.max(...others) > Math.min(...own) + slack;
}));

/** Where to put a copy of an item: beside it in the same room, on free floor if there is some. */
export const besideItem = (plan: FloorPlan, item: Item): Point => {
  const [x, y] = item.positionM;
  const room = plan.spaces.find((s) => s.id === item.spaceId);
  const angle = radians(item.rotationDeg);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const gap = 0.1;
  const spots = [1, 2, 3].flatMap((n) => [[1, 0], [-1, 0], [0, -1], [0, 1]].map(([i = 0, j = 0]): Point => {
    const [dx, dy] = [i * n * (item.widthM + gap), j * n * (item.depthM + gap)];
    return [x + dx * c - dy * s, y + dx * s + dy * c];
  }));
  if (!room) return [x, y];
  const inside = (p: Point) => ringOf(item, p).every((q) => contains(regionOf(room), q));
  const others = there(plan.items).filter((i) => i.spaceId === room.id && (i.category === 'lighting') === (item.category === 'lighting')).map((i) => itemRing(i));
  return spots.find((p) => inside(p) && !others.some((o) => crossing(ringOf(item, p), o))) ?? spots.find(inside) ?? spots.find((p) => contains(regionOf(room), p)) ?? [x, y];
};

/** Places for lamps in even rows about `spacingM` apart, half a step from the walls, and how the rows are turned. */
export const lampRows = (space: Space, spacingM: number): { readonly placesM: Point[]; readonly rotationDeg: number } => {
  const region = regionOf(space);
  const [longest] = space.outlineM.map((a, i) => { const b = space.outlineM[(i + 1) % space.outlineM.length] ?? a; return [b[0] - a[0], b[1] - a[1]] as const; }).sort((a, b) => Math.hypot(...b) - Math.hypot(...a));
  const [dx, dy] = longest ?? [1, 0];
  const degrees = ((((Math.atan2(dy, dx) * 180) / Math.PI) % 180) + 180) % 180;
  const rotationDeg = Math.abs(degrees - 180) < 0.05 ? 0 : Math.round(degrees * 10) / 10;
  const [c, s] = [Math.cos(radians(rotationDeg)), Math.sin(radians(rotationDeg))];
  const turned = space.outlineM.map(([x, y]) => [x * c + y * s, y * c - x * s] as const);
  const [us, vs] = [turned.map((p) => p[0]), turned.map((p) => p[1])];
  const steps = (list: readonly number[]): number[] => {
    const [low, high] = [Math.min(...list), Math.max(...list)];
    const n = Math.max(1, Math.round((high - low) / spacingM));
    return Array.from({ length: n }, (_, i) => low + ((i + 0.5) * (high - low)) / n);
  };
  const rows = steps(vs);
  const placesM = steps(us).flatMap((u) => rows.map((v): Point => [u * c - v * s, u * s + v * c])).filter((p) => contains(region, p));
  return { placesM: placesM.length > 0 ? placesM : [labelSpot(region).at], rotationDeg };
};
