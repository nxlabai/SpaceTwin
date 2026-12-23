import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry.ts';
import { areaWithHolesM2 } from '../../src/core/geometry.ts';
import { EXAMPLE } from '../../src/presets/index.ts';
import { MeshBuilder } from '../../src/scene/mesh.ts';
import type { Mesh } from '../../src/scene/mesh.ts';
import { CUT_M, planMeshes } from '../../src/scene/plan-mesh.ts';
import { SURFACES } from '../../src/scene/surfaces.ts';
import type { Surface } from '../../src/scene/surfaces.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

type Corner = readonly [number, number, number];
interface Triangle { readonly surface: Surface | undefined; readonly corners: readonly [Corner, Corner, Corner]; readonly normal: Corner }
const trianglesOf = ({ position, normal, surface }: Mesh): Triangle[] => Array.from({ length: surface.length / 3 }, (_, i) => {
  const at = (k: number): Corner => [position[k * 3] ?? NaN, position[k * 3 + 1] ?? NaN, position[k * 3 + 2] ?? NaN];
  return { surface: SURFACES[surface[i * 3] ?? 255], corners: [at(i * 3), at(i * 3 + 1), at(i * 3 + 2)], normal: [(normal[i * 9] ?? 0) / 127, (normal[i * 9 + 1] ?? 0) / 127, (normal[i * 9 + 2] ?? 0) / 127] };
});
const cross = ([a, b, c]: Triangle['corners']): Corner => {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
const levelArea = (triangles: readonly Triangle[]) => triangles.filter((t) => t.normal[2] > 0.9).reduce((sum, t) => sum + cross(t.corners)[2] / 2, 0);
const square = (x: number, y: number, s: number): Point[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

describe('MeshBuilder', () => {
  it('turns every triangle to the side its normal points to, whatever way the outline runs', () => {
    for (const reverse of [false, true]) {
      const outer = reverse ? square(0, 0, 4).reverse() : square(0, 0, 4);
      const hole = reverse ? square(1, 1, 1) : square(1, 1, 1).reverse();
      const triangles = trianglesOf(new MeshBuilder().prism([outer, hole], 0, 2, 'wall', 'wall-top', 0.05).build());
      expect(triangles.length).toBeGreaterThan(20);
      for (const t of triangles) {
        const n = cross(t.corners);
        expect(n[0] * t.normal[0] + n[1] * t.normal[1] + n[2] * t.normal[2]).toBeGreaterThan(0);
      }
    }
  });
  it('covers exactly the area of an outline with a hole', () => {
    expect(levelArea(trianglesOf(new MeshBuilder().flat([square(0, 0, 4), square(1, 1, 1)], 0, 'floor-tile').build()))).toBeCloseTo(15, 6);
  });
  it('grows beyond its first size and ignores outlines without an area', () => {
    const builder = new MeshBuilder().flat([[[0, 0], [1, 0]]], 0, 'wall');
    expect(builder.corners).toBe(0);
    for (let i = 0; i < 1000; i += 1) builder.prism([square(i, 0, 0.5)], 0, 1, 'wall');
    expect(builder.build().surface).toHaveLength(1000 * 30);
  });
});

/** Sum of all triangles as arrows as long as they are large. It is nothing for bodies that are closed all around. */
const openness = (triangles: readonly Triangle[]): Corner => triangles.map((t) => cross(t.corners)).reduce<Corner>(([x, y, z], [a, b, c]) => [x + a, y + b, z + c], [0, 0, 0]);
/** Six times the volume inside. */
const inside = (triangles: readonly Triangle[]) => triangles.reduce((sum, { corners }) => { const [n, [x, y, z]] = [cross(corners), corners[0]]; return sum + n[0] * x + n[1] * y + n[2] * z; }, 0);

describe('bodies that can be cut open', () => {
  it('are closed all around and face outwards, with holes too', () => {
    const triangles = trianglesOf(new MeshBuilder().solid([square(3, 5, 4), square(4, 6, 1)], 0.5, 2.5, 'wall', 'wall-top').build());
    for (const v of openness(triangles)) expect(v).toBeCloseTo(0, 4);
    expect(inside(triangles) / 6).toBeCloseTo(15 * 2, 3);
    for (const t of triangles) {
      const n = cross(t.corners);
      expect(n[0] * t.normal[0] + n[1] * t.normal[1] + n[2] * t.normal[2]).toBeGreaterThan(0);
    }
  });
  it('floors around columns in a row have no corner in the middle of an edge', () => {
    const triangles = trianglesOf(new MeshBuilder().flat([square(0, 0, 20), square(3, 5, 1), square(8, 5, 1), square(13, 5, 1)], 0, 'floor-epoxy').build());
    expect(levelArea(triangles)).toBeCloseTo(397, 3);
    const corners = triangles.flatMap((t) => t.corners);
    const split = triangles.flatMap(({ corners: [a, b, c] }) => [[a, b], [b, c], [c, a]] as const).filter(([a, b]) => corners.some(([x, y]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const along = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / length;
      return along > 1e-4 && along < length - 1e-4 && Math.abs((x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) / length < 1e-4;
    }));
    expect(split).toEqual([]);
  });
});

describe('planMeshes', () => {
  const plan = EXAMPLE.base;
  const { floors: floorMesh, structure, items, glass, lintels, looks } = planMeshes(plan);
  const triangles = trianglesOf(structure);

  it('keeps the size of every floor', () => {
    const floors = trianglesOf(floorMesh).filter((t) => t.surface?.startsWith('floor-'));
    const spaces = plan.spaces.reduce((sum, s) => sum + areaWithHolesM2(s.outlineM, s.holesM), 0);
    const thresholds = plan.openings.filter((o) => o.kind !== 'window').reduce((sum, o) => sum + Math.hypot(o.spanM[1][0] - o.spanM[0][0], o.spanM[1][1] - o.spanM[0][1]) * (plan.walls.find((w) => w.id === o.wallId)?.thicknessM.value ?? 0), 0);
    expect(levelArea(floors)).toBeCloseTo(spaces + thresholds, 2);
  });

  it('leaves the doors open in the walls', () => {
    const tops = triangles.filter((t) => t.surface === 'wall-top');
    for (const { spanM: [a, b] } of plan.openings.filter((o) => o.kind === 'door')) {
      const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const over = tops.some(({ corners: [p, q, r] }) => {
        const side = (m: Corner, n: Corner) => (n[0] - m[0]) * (y - m[1]) - (n[1] - m[1]) * (x - m[0]);
        return side(p, q) > 0 && side(q, r) > 0 && side(r, p) > 0;
      });
      expect(over).toBe(false);
    }
  });

  it('cuts everything at one height and puts nothing below the floor', () => {
    for (const mesh of [floorMesh, structure, items, glass, lintels]) {
      const heights = mesh.position.filter((_, i) => i % 3 === 2);
      expect(heights.every((z) => z >= 0 && z <= CUT_M + 1e-6)).toBe(true);
      expect(mesh.position.every(Number.isFinite)).toBe(true);
    }
  });

  it('makes walls, columns and doors that are closed all around, so that a cut through them can be filled', () => {
    for (const mesh of [structure, lintels]) for (const v of openness(trianglesOf(mesh))) expect(Math.abs(v)).toBeLessThan(0.01);
  });

  it('closes the walls over doors for views from the side, from the head of the door up', () => {
    const doors = plan.openings.filter((o) => o.kind === 'door' && o.heightM.value < CUT_M);
    const over = trianglesOf(lintels);
    expect(doors.length).toBeGreaterThan(0);
    for (const { spanM: [a, b], heightM } of doors) {
      const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const own = over.flatMap((t) => t.corners).filter(([px, py]) => Math.hypot(px - x, py - y) < Math.hypot(b[0] - a[0], b[1] - a[1]) / 2 + 0.3);
      expect(Math.min(...own.map((p) => p[2]))).toBeCloseTo(heightM.value, 4);
      expect(Math.max(...own.map((p) => p[2]))).toBeCloseTo(CUT_M, 4);
    }
  });

  it('gives panes to the windows only', () => {
    expect(trianglesOf(glass)).toHaveLength(10 * plan.openings.filter((o) => o.kind === 'window').length);
  });

  it('puts items where the plan has them, mirrored ones included', () => {
    const [item] = smallPlan.items;
    if (!item) throw new Error('No item');
    const body = { outlineM: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0], [-0.5, 0.5]] as [number, number][], cellsM: [] };
    const place = (mirrored: boolean) => planMeshes({
      ...smallPlan, spaces: smallPlan.spaces.map((s) => ({ ...s, spaceType: 'office' })), shapes: [{ definitionId: 'd', widthM: 1, depthM: 1, bodies: [body] }],
      items: [{ ...item, category: 'equipment', definitionId: 'd', positionM: [10, 20, 0], rotationDeg: 90, mirrored, widthM: 1, depthM: 1 }],
    }).items;
    for (const mirrored of [false, true]) {
      const own = trianglesOf(place(mirrored));
      const corners = own.flatMap((t) => t.corners);
      const near = (x: number, y: number) => corners.some(([px, py]) => Math.hypot(px - x, py - y) < 0.03);
      // The corner at (0.5, 0) comes to (10, 20.5) either way; the one at (-0.5, 0.5) to one side or the other.
      expect([near(10, 20.5), near(9.5, 19.5), near(10.5, 19.5)]).toEqual([true, true, true]);
      expect(near(9.5, 20.5)).toBe(mirrored);
      expect(near(10.5, 20.5)).toBe(!mirrored);
      for (const t of own) {
        const n = cross(t.corners);
        expect(n[0] * t.normal[0] + n[1] * t.normal[1] + n[2] * t.normal[2]).toBeGreaterThan(0);
      }
    }
  });

  it('shows no furniture in a space nobody described', () => {
    const [item] = plan.items;
    const shaft = [...looks].find(([, look]) => look.use === 'unused')?.[0];
    if (!item || shaft === undefined) throw new Error('The example has no shaft');
    expect(planMeshes({ ...plan, items: [{ ...item, spaceId: shaft }] }).items.surface).toHaveLength(0);
  });

  it('covers the walls of a room only on its side, and not over its doors and windows', () => {
    const room = plan.spaces.find((s) => s.name.ko === '회의실-1');
    if (!room) throw new Error('No room');
    const wood = planMeshes({ ...plan, spaces: plan.spaces.map((s) => (s === room ? { ...s, wallFinish: { basis: 'user' as const, value: 'wood' } } : s)) });
    const own = trianglesOf(wood.structure).filter((t) => t.surface === 'wall-wood');
    expect(own.length).toBeGreaterThan(0);
    const corners = own.flatMap((t) => t.corners);
    const near = room.outlineM.map((p) => p[0]);
    const across = room.outlineM.map((p) => p[1]);
    // Inside the outline of the room, so the rooms next door keep their walls.
    expect(corners.every(([x = 0, y = 0]) => x > Math.min(...near) - 0.001 && x < Math.max(...near) + 0.001 && y > Math.min(...across) - 0.001 && y < Math.max(...across) + 0.001)).toBe(true);
    for (const { spanM: [a, b] } of plan.openings.filter((o) => o.kind === 'door' && o.joins.includes(room.id))) {
      const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(corners.some(([x = 0, y = 0]) => Math.hypot(x - mx, y - my) < 0.3)).toBe(false);
    }
    for (const v of openness(trianglesOf(wood.structure))) expect(Math.abs(v)).toBeLessThan(0.01);
  });

  it('draws nothing that was rejected', () => {
    const gone = <T extends { readonly status: string }>(list: readonly T[]) => list.map((e) => ({ ...e, status: 'rejected' as const }));
    const none = planMeshes({ ...plan, spaces: gone(plan.spaces), walls: gone(plan.walls), columns: gone(plan.columns), openings: gone(plan.openings), virtualBoundaries: gone(plan.virtualBoundaries), items: gone(plan.items) });
    expect([none.floors, none.structure, none.items, none.glass, none.lintels].map((m) => m.surface.length)).toEqual([0, 0, 0, 0, 0]);
  });
});
