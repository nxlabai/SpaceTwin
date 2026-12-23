import type { Point, Region } from '../core/geometry.ts';
import type { FloorPlan } from '../core/schema/index.ts';

/** Rectangle around a line, such as a wall around its axis. */
export const band = ([a, b]: readonly [Point, Point], width: number): Point[] => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [nx, ny] = [(-(b[1] - a[1]) / length) * (width / 2), ((b[0] - a[0]) / length) * (width / 2)];
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
};

export const itemRing = ({ positionM: [x, y], rotationDeg, widthM, depthM }: Pick<FloorPlan['items'][number], 'positionM' | 'rotationDeg' | 'widthM' | 'depthM'>): Point[] => {
  const angle = (rotationDeg * Math.PI) / 180;
  const [dx, dy] = [(Math.cos(angle) * widthM) / 2, (Math.sin(angle) * widthM) / 2];
  return band([[x - dx, y - dy], [x + dx, y + dy]], depthM);
};

/** Thickness of a wall that is not on the plan. */
const USUAL_WALL_M = 0.1;

/** Floor an element of the plan covers. A boundary without a wall covers none and gives its line, there and back. */
export const footprint = (plan: FloorPlan, id: string): Region | null => {
  const space = plan.spaces.find((s) => s.id === id);
  if (space) return [space.outlineM, ...space.holesM ?? []];
  const column = plan.columns.find((c) => c.id === id);
  if (column) return [column.outlineM];
  const boundary = plan.virtualBoundaries.find((v) => v.id === id);
  if (boundary) return [boundary.lineM];
  const wall = plan.walls.find((w) => w.id === id);
  const opening = plan.openings.find((o) => o.id === id);
  const item = plan.items.find((i) => i.id === id);
  const ring = wall ? band(wall.axisM, wall.thicknessM.value)
    : opening ? band(opening.spanM, plan.walls.find((w) => w.id === opening.wallId)?.thicknessM.value ?? USUAL_WALL_M)
      : item ? itemRing(item) : null;
  return ring && [ring];
};
