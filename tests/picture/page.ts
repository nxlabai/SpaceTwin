import { contains } from '../../src/core/geometry.ts';
import type { Point, Region } from '../../src/core/geometry.ts';
import { EXAMPLE } from '../../src/presets/index.ts';
import { ISOMETRIC_DEG, wholeSpan } from '../../src/scene/camera.ts';
import { planMeshes } from '../../src/scene/plan-mesh.ts';
import { fitBox, planPaths, viewBoxAt } from '../../src/scene/plan-paths.ts';
import type { ViewBox } from '../../src/scene/plan-paths.ts';
import { PlanRenderer } from '../../src/scene/plan-renderer.ts';
import type { Look } from '../../src/scene/plan-renderer.ts';
import { hexOf } from './colour.ts';
import type { Rgb } from './colour.ts';

/** What `tools/check-picture.ts` measures in the browser. */
export interface Measured {
  /** Usual colour of each floor finish, away from furniture. */
  readonly floors: Readonly<Record<string, string>>;
  /** Distance between the edges of each wall in the picture and in the plan. */
  readonly walls: readonly { readonly id: string; readonly errorMm: number; readonly pixelMm: number }[];
  /** Mean colours of the fields of a grid over each view, row by row. */
  readonly views: Readonly<Record<string, readonly string[]>>;
  readonly pictures: Readonly<Record<string, string>>;
}
declare global {
  interface Window { measured?: Promise<Measured> }
}

export const GRID = [30, 19] as const;
const [WIDTH, HEIGHT] = [1200, 760];
const WALL_VIEW_M = 3;
/** Sum of red, green and blue half way between the cut through a wall and what is beside it. */
const DARK = 130;

const measure = async (): Promise<Measured> => {
  const plan = EXAMPLE.base;
  const paths = planPaths(plan);
  const canvas = document.querySelector('canvas');
  if (!canvas) throw new Error('No canvas.');
  // The same light everywhere, whatever draws it.
  const renderer = new PlanRenderer(canvas, { mapTexels: 700_000, directions: 16 });
  const meshes = planMeshes(plan);
  const copy = document.createElement('canvas');
  [copy.width, copy.height] = [WIDTH, HEIGHT];
  const paper = copy.getContext('2d', { willReadFrequently: true });
  if (!paper) throw new Error('No 2D canvas.');
  const draw = (look: Look): Uint8ClampedArray => {
    renderer.setView({ look, width: WIDTH, height: HEIGHT, pixelRatio: 1 });
    renderer.drawNow();
    paper.drawImage(canvas, 0, 0);
    return paper.getImageData(0, 0, WIDTH, HEIGHT).data;
  };
  const at = (data: Uint8ClampedArray, x: number, y: number): Rgb => [0, 1, 2].map((i) => data[(y * WIDTH + x) * 4 + i] ?? 0) as unknown as Rgb;
  const whole = fitBox(viewBoxAt(paths.bounds, 0.6), WIDTH, HEIGHT);
  draw({ projection: 'flat', box: whole });
  await renderer.setPlan(meshes, paths.bounds);

  // Floors, from a view without perspective.
  const flat = draw({ projection: 'flat', box: whole });
  const metres = whole.width / WIDTH;
  const seen = new Map<string, Rgb[]>();
  for (const s of plan.spaces) {
    const rings: Region = [s.outlineM, ...s.holesM ?? []];
    const own = plan.items.filter((i) => i.spaceId === s.id);
    const finish = meshes.looks.get(s.id)?.finish ?? '';
    const list = seen.get(finish) ?? [];
    seen.set(finish, list);
    for (let y = 0; y < HEIGHT; y += 4) {
      for (let x = 0; x < WIDTH; x += 4) {
        const p: Point = [whole.x + (x + 0.5) * metres, -(whole.y + (y + 0.5) * metres)];
        if (contains(rings, p) && !own.some((i) => Math.hypot(p[0] - i.positionM[0], p[1] - i.positionM[1]) < Math.hypot(i.widthM, i.depthM) / 2)) list.push(at(flat, x, y));
      }
    }
  }
  const middle = (values: number[]): number => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  const floors = Object.fromEntries([...seen].map(([finish, list]) => [finish, hexOf([0, 1, 2].map((i) => middle(list.map((c) => c[i] ?? 0))) as unknown as Rgb)]));

  // Walls between two rooms, each at a place where nothing else stands.
  const walls: Measured['walls'][number][] = [];
  const outside = (p: Point) => !plan.spaces.some((s) => contains([s.outlineM, ...s.holesM ?? []], p));
  for (const { id, axisM: [a, b], thicknessM: { value: thickness } } of plan.walls) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [upright, level] = [Math.abs(a[0] - b[0]) < 1e-6, Math.abs(a[1] - b[1]) < 1e-6];
    if (length < 1 || (!upright && !level)) continue;
    const free = Array.from({ length: 41 }, (_, i): Point => [a[0] + ((b[0] - a[0]) * (i + 1)) / 42, a[1] + ((b[1] - a[1]) * (i + 1)) / 42]).find(([x, y]) => {
      const beside = (d: number): Point => (upright ? [x + d, y] : [x, y + d]);
      return !outside(beside(0.4)) && !outside(beside(-0.4))
        && !plan.openings.some(({ spanM: [p, q] }) => Math.hypot((p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - y) < Math.hypot(q[0] - p[0], q[1] - p[1]) / 2 + 0.3)
        && !plan.walls.some((w) => w.id !== id && [w.axisM[0], w.axisM[1]].some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.5))
        && !plan.items.some((i) => Math.hypot(i.positionM[0] - x, i.positionM[1] - y) < Math.hypot(i.widthM, i.depthM) / 2 + 0.2);
    });
    if (!free) continue;
    const pixels = upright ? WIDTH : HEIGHT;
    const step = WALL_VIEW_M / pixels;
    const box: ViewBox = { x: free[0] - (WIDTH * step) / 2, y: -free[1] - (HEIGHT * step) / 2, width: WIDTH * step, height: HEIGHT * step };
    const data = draw({ projection: 'flat', box });
    const dark = (i: number) => (upright ? at(data, i, HEIGHT >> 1) : at(data, WIDTH >> 1, i)).reduce((sum, v) => sum + v, 0) < DARK;
    let [from, to] = [pixels >> 1, pixels >> 1];
    while (from > 0 && dark(from - 1)) from -= 1;
    while (to < pixels && dark(to)) to += 1;
    const edges = [from, to].map((i) => (i - pixels / 2) * step);
    walls.push({ id, errorMm: 1000 * Math.max(...edges.map((e, i) => Math.abs(e - (i === 0 ? -thickness : thickness) / 2))), pixelMm: 1000 * step });
  }

  const cell = [WIDTH / GRID[0], HEIGHT / GRID[1]] as const;
  const aside = (more: object, cutM = 2.1): Look => ({
    projection: 'space', cutM,
    camera: { target: [(paths.bounds.minX + paths.bounds.maxX) / 2, (paths.bounds.minY + paths.bounds.maxY) / 2], spanM: wholeSpan(paths.bounds, WIDTH / HEIGHT, ISOMETRIC_DEG, true), azimuthDeg: 45, elevationDeg: ISOMETRIC_DEG, parallel: true, ...more },
  });
  // The office with the most furniture shows most kinds of surfaces.
  const count = (id: string) => plan.items.filter((i) => i.spaceId === id).length;
  const office = plan.spaces.filter((s) => meshes.looks.get(s.id)?.use === 'office').sort((a, b) => count(b.id) - count(a.id))[0];
  const [ox, oy] = paths.spaces.find((s) => s.id === office?.id)?.label ?? [0, 0];
  const looks: Readonly<Record<string, Look>> = {
    top: { projection: 'top', box: whole }, close: { projection: 'top', box: { x: ox - 7, y: -oy - 4.4, width: 14, height: (14 * HEIGHT) / WIDTH } }, isometric: aside({}),
    perspective: aside({ parallel: false, spanM: 12, target: [ox, oy], azimuthDeg: 60, elevationDeg: 38 }), uncut: aside({ parallel: false, spanM: 60, azimuthDeg: 200 }, 2.7), emphasis: aside({ azimuthDeg: 315 }),
  };
  const views: Record<string, string[]> = {};
  const pictures: Record<string, string> = {};
  for (const [name, look] of Object.entries(looks)) {
    renderer.setEmphasis(name === 'emphasis' && office ? [[office.outlineM, ...office.holesM ?? []]] : null);
    const data = draw(look);
    views[name] = Array.from({ length: GRID[0] * GRID[1] }, (_, i) => {
      const [left, up] = [(i % GRID[0]) * cell[0], Math.floor(i / GRID[0]) * cell[1]];
      const sum = [0, 0, 0];
      for (let y = 0; y < cell[1]; y += 1) for (let x = 0; x < cell[0]; x += 1) at(data, left + x, up + y).forEach((v, k) => { sum[k] = (sum[k] ?? 0) + v; });
      return hexOf(sum.map((v) => v / (cell[0] * cell[1])) as unknown as Rgb);
    });
    pictures[name] = copy.toDataURL('image/png');
  }
  renderer.dispose();
  return { floors, walls, views, pictures };
};
window.measured = measure();
