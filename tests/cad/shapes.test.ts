import { describe, expect, it } from 'vitest';
import { drawnBodies } from '../../src/cad/recognize/shapes.ts';
import { polygonAreaM2 } from '../../src/core/geometry.ts';
import type { Point } from '../../src/core/geometry.ts';
import { recognize } from '../../src/cad/recognize/recognize.ts';
import { spaceAreaM2 } from '../../src/core/schema/index.ts';
import { read } from './helpers.ts';
import { PROFILE_B, STYLE_B } from './plan-builder.ts';
import { PLANT_AREAS, PLANT_SHAFT_M2, plant } from './plant.ts';

/** Lines as pairs of ends. */
const line = (ax: number, ay: number, bx: number, by: number): Point[] => [[ax, ay], [bx, by]];
const box = (x: number, y: number, w: number, d: number): Point[] => [...line(x, y, x + w, y), ...line(x + w, y, x + w, y + d), ...line(x + w, y + d, x, y + d), ...line(x, y + d, x, y)];

describe('outlines from the lines of a block', () => {
  it('reads a plain table as one body of its size', () => {
    const [body, ...others] = drawnBodies(box(-0.8, -0.4, 1.6, 0.8), 1.6, 0.8);
    expect(others).toEqual([]);
    expect(polygonAreaM2(body?.outlineM ?? [])).toBeCloseTo(1.28, 1);
    expect(body?.outlineM).toHaveLength(4);
  });
  it('keeps parts that do not touch apart, and lines inside a part as its cells', () => {
    const bodies = drawnBodies([...box(-0.8, 0, 1.6, 0.7), ...box(-0.25, -0.7, 0.5, 0.5), ...box(-0.25, -0.7, 0.5, 0.1)], 1.6, 1.5);
    expect(bodies.map((b) => b.cellsM.length).sort()).toEqual([1, 2]);
  });
  it('gives a body even when the lines leave a gap at a corner', () => {
    const open = [...line(-0.5, -0.5, 0.5, -0.5), ...line(0.5, -0.5, 0.5, 0.5), ...line(0.5, 0.5, -0.5, 0.5), ...line(-0.5, 0.5, -0.5, -0.46)];
    expect(polygonAreaM2(drawnBodies(open, 1, 1)[0]?.outlineM ?? [])).toBeCloseTo(1, 1);
  });
  it('falls back to the space the lines take when they enclose nothing', () => {
    const cross = [...line(-0.5, 0, 0.5, 0), ...line(0, -0.5, 0, 0.5)];
    expect(drawnBodies(cross, 1, 1)).toHaveLength(1);
  });
});

describe('furnished plant', async () => {
  const profile = { ...PROFILE_B, layers: [{ match: '^F-05', category: 'fixture' as const }, ...PROFILE_B.layers] };
  const { plan } = recognize(await read(plant(STYLE_B).build()), { profile, source: { format: 'dxf', version: 'AC1027', sha256: '0'.repeat(64), profileId: 'x' } });

  it('has the areas computed by hand', () => {
    for (const s of plan.spaces) expect(Math.abs(spaceAreaM2(s) / (PLANT_AREAS[s.name.ko] ?? PLANT_SHAFT_M2) - 1), s.name.ko).toBeLessThan(0.005);
    expect(plan.spaces).toHaveLength(Object.keys(PLANT_AREAS).length + 1);
  });
  it('holds one shape for each kind of item, however often it is placed', () => {
    const ids = plan.shapes?.map((s) => s.definitionId) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(plan.items.map((i) => i.definitionId))).toEqual(new Set(ids));
    expect(plan.items.length).toBeGreaterThan(4 * ids.length);
  });
  it('marks every height of an item as an estimate', () => {
    expect(new Set(plan.items.map((i) => i.heightM.basis))).toEqual(new Set(['assumed']));
  });
});
