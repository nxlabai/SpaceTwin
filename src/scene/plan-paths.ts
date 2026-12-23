import type { Point } from '../core/geometry.ts';
import type { FloorPlan } from '../core/schema/index.ts';

/** Shapes of a plan as SVG path data. Plans count upwards and SVG downwards, so y is negated everywhere. */

const n = (v: number): string => String(Math.round(v * 1000) / 1000);
const xy = ([x, y]: Point): string => `${n(x)} ${n(-y)}`;

export const linePath = (points: readonly Point[]): string => `M${points.map(xy).join('L')}`;
export const ringPath = (rings: readonly (readonly Point[])[]): string => rings.map((ring) => `${linePath(ring)}Z`).join('');

/** Rectangle around a line, such as a wall around its axis. */
export const bandPath = ([a, b]: readonly [Point, Point], width: number): string => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length === 0) return '';
  const [nx, ny] = [(-(b[1] - a[1]) / length) * (width / 2), ((b[0] - a[0]) / length) * (width / 2)];
  return ringPath([[[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]]]);
};

const itemPath = ({ positionM: [x, y], rotationDeg, widthM, depthM }: FloorPlan['items'][number]): string => {
  const angle = (rotationDeg * Math.PI) / 180;
  const [dx, dy] = [(Math.cos(angle) * widthM) / 2, (Math.sin(angle) * widthM) / 2];
  return bandPath([[x - dx, y - dy], [x + dx, y + dy]], depthM);
};

/** Middle of the longest free stretch halfway up, so that the label of an L-shaped room lies inside it. `widthM` is the length of that stretch. */
export const labelSpot = (rings: readonly (readonly Point[])[]): { readonly at: Point; readonly widthM: number } => {
  const ys = (rings[0] ?? []).map((p) => p[1]);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-4;
  const xs = rings.flatMap((ring) => ring.flatMap(([ax, ay], i): number[] => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    return (ay <= y) === (by <= y) ? [] : [ax + ((bx - ax) * (y - ay)) / (by - ay)];
  })).sort((a, b) => a - b);
  let best: readonly [number, number] = [xs[0] ?? 0, xs[1] ?? xs[0] ?? 0];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const [a, b] = [xs[i] ?? 0, xs[i + 1] ?? 0];
    if (b - a > best[1] - best[0]) best = [a, b];
  }
  return { at: [(best[0] + best[1]) / 2, y], widthM: best[1] - best[0] };
};

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface PlanPaths {
  readonly bounds: Bounds;
  readonly spaces: readonly { readonly id: string; readonly outline: string; readonly label: Point; readonly labelWidthM: number; readonly heightM: number }[];
  readonly walls: string;
  readonly columns: string;
  readonly items: string;
  /** Gaps in the walls, then a line for what stands in each. */
  readonly gaps: string;
  readonly openings: Readonly<Record<FloorPlan['openings'][number]['kind'], string>>;
  readonly boundaries: string;
}

/** Everything a drawing of the plan needs. Large plans have thousands of walls, so each kind becomes one path. */
export const planPaths = (plan: FloorPlan): PlanPaths => {
  const shown = <T extends { readonly status: string }>(list: readonly T[]): T[] => list.filter((e) => e.status !== 'rejected');
  const [spaces, walls, columns, openings] = [shown(plan.spaces), shown(plan.walls), shown(plan.columns), shown(plan.openings)];
  const thickness = new Map(plan.walls.map((w) => [w.id, w.thicknessM.value]));
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const list of [...spaces.map((s) => s.outlineM), ...walls.map((w) => w.axisM), ...columns.map((c) => c.outlineM)]) {
    for (const [x, y] of list) {
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.maxY = Math.max(bounds.maxY, y);
    }
  }
  const of = (kind: FloorPlan['openings'][number]['kind']) => openings.filter((o) => o.kind === kind).map((o) => linePath(o.spanM)).join('');
  return {
    bounds: Number.isFinite(bounds.minX) ? bounds : { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    spaces: spaces.map((s) => {
      const rings = [s.outlineM, ...s.holesM ?? []];
      const ys = s.outlineM.map((p) => p[1]);
      const { at, widthM } = labelSpot(rings);
      return { id: s.id, outline: ringPath(rings), label: at, labelWidthM: widthM, heightM: Math.max(...ys) - Math.min(...ys) };
    }),
    walls: walls.map((w) => bandPath(w.axisM, w.thicknessM.value)).join(''),
    columns: columns.map((c) => ringPath([c.outlineM])).join(''),
    items: shown(plan.items).map(itemPath).join(''),
    gaps: openings.map((o) => bandPath(o.spanM, (thickness.get(o.wallId) ?? 0.1) + 0.01)).join(''),
    openings: { door: of('door'), window: of('window'), shutter: of('shutter'), open: of('open') },
    boundaries: shown(plan.virtualBoundaries).map((v) => linePath(v.lineM)).join(''),
  };
};

export interface ViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Part of the plan to show, in SVG coordinates. Zoomed in, it is centred on `at` but never leaves the plan. */
export const viewBoxAt = (bounds: Bounds, margin: number, zoom = 1, at?: Point): ViewBox => {
  const whole = { x: bounds.minX - margin, y: -bounds.maxY - margin, width: bounds.maxX - bounds.minX + 2 * margin, height: bounds.maxY - bounds.minY + 2 * margin };
  const [width, height] = [whole.width / zoom, whole.height / zoom];
  const [cx, cy] = at ? [at[0], -at[1]] : [whole.x + whole.width / 2, whole.y + whole.height / 2];
  const within = (start: number, low: number, high: number) => Math.min(Math.max(start, low), high);
  return { x: within(cx - width / 2, whole.x, whole.x + whole.width - width), y: within(cy - height / 2, whole.y, whole.y + whole.height - height), width, height };
};
