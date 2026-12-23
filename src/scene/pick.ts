import { contains } from '../core/geometry.ts';
import type { Point } from '../core/geometry.ts';
import type { FloorPlan } from '../core/schema/index.ts';
import type { Surface } from './surfaces.ts';

/** Distance from a point to a stretch of a line, and the point of the stretch that is nearest. */
export const nearestOnLine = (a: Point, b: Point, p: Point): { readonly at: Point; readonly gap: number } => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  const at: Point = [a[0] + dx * t, a[1] + dy * t];
  return { at, gap: Math.hypot(at[0] - p[0], at[1] - p[1]) };
};
const gapTo = (line: readonly Point[], p: Point): number => Math.min(...line.slice(1).map((b, i) => nearestOnLine(line[i] ?? b, b, p).gap));

const there = <T extends { readonly status: string }>(list: readonly T[]) => list.filter((e) => e.status !== 'rejected');

/** Walls take less room beside them than other lines, because spaces are picked more often. */
const WALL_SHARE = 0.4;

/**
 * What the user means by a place on the plan. Thin things come first, because everything lies on a space.
 * `reachM` is how far beside a line still counts, and grows when the plan is shown smaller.
 */
export const pick = (plan: FloorPlan, p: Point, reachM: number, shown: { readonly openings: boolean; readonly items: boolean; readonly lamps?: boolean }): string | null => {
  const nearest = (list: readonly { readonly id: string; readonly gap: number }[]) => list.filter((e) => e.gap <= reachM).sort((a, b) => a.gap - b.gap)[0]?.id;
  const thin = nearest([
    ...(shown.openings ? there(plan.openings).map((o) => ({ id: o.id, gap: gapTo(o.spanM, p) })) : []),
    ...there(plan.virtualBoundaries).map((v) => ({ id: v.id, gap: gapTo(v.lineM, p) })),
  ]);
  if (thin !== undefined) return thin;
  const column = there(plan.columns).find((c) => contains([c.outlineM], p));
  if (column) return column.id;
  const item = shown.items || shown.lamps ? there(plan.items).filter(({ category, positionM: [x, y], rotationDeg, widthM, depthM }) => {
    if (!(category === 'lighting' ? shown.lamps ?? shown.items : shown.items)) return false;
    const [c, s] = [Math.cos((rotationDeg * Math.PI) / 180), Math.sin((rotationDeg * Math.PI) / 180)];
    const [dx, dy] = [p[0] - x, p[1] - y];
    return Math.abs(dx * c + dy * s) <= widthM / 2 && Math.abs(dy * c - dx * s) <= depthM / 2;
  }).sort((a, b) => a.widthM * a.depthM - b.widthM * b.depthM)[0] : undefined;
  if (item) return item.id;
  const wall = there(plan.walls).map((w) => ({ id: w.id, gap: gapTo(w.axisM, p) - w.thicknessM.value / 2 })).filter((w) => w.gap <= reachM * WALL_SHARE).sort((a, b) => a.gap - b.gap)[0];
  if (wall) return wall.id;
  const space = there(plan.spaces).find((s) => contains([s.outlineM, ...s.holesM ?? []], p));
  // Beside a thin wall and outside of every space, the wall is meant.
  return space?.id ?? nearest(there(plan.walls).map((w) => ({ id: w.id, gap: Math.max(0, gapTo(w.axisM, p) - w.thicknessM.value / 2) }))) ?? null;
};

/** What a view from the side shows at a pixel. */
export interface Hit {
  readonly at: Point;
  readonly heightM: number;
  /** Direction an upright surface faces, or null for a level one. */
  readonly facing: Point | null;
  readonly surface: Surface;
}
const OF_OPENINGS: ReadonlySet<Surface> = new Set<Surface>(['door', 'handle', 'frame', 'glass', 'shutter']);
/** From a side of a thing into it. */
const INWARD_M = 0.02;

/** What the user means by something seen from the side. `reachM` is how far beside a line on the floor still counts. */
export const pickSeen = (plan: FloorPlan, { at: [x, y], heightM, facing, surface }: Hit, reachM: number): string | null => {
  const p: Point = facing ? [x - facing[0] * INWARD_M, y - facing[1] * INWARD_M] : [x, y];
  if (OF_OPENINGS.has(surface)) {
    // An open door stands beside its gap, but never further away than it is wide.
    const near = there(plan.openings).map((o) => ({ id: o.id, gap: gapTo(o.spanM, p), width: Math.hypot(o.spanM[1][0] - o.spanM[0][0], o.spanM[1][1] - o.spanM[0][1]) }))
      .filter((o) => o.gap <= o.width + INWARD_M).sort((a, b) => a.gap - b.gap)[0];
    if (near) return near.id;
  }
  // Lamps hang over other things, so only what is seen of the lamp itself means the lamp.
  if (surface === 'glow') return pick(plan, p, 0, { openings: false, items: false, lamps: true });
  // Only on the floor may one mean a line that is a little beside the pointer.
  return pick(plan, p, heightM < INWARD_M && !facing ? reachM : INWARD_M, { openings: true, items: true, lamps: false });
};
