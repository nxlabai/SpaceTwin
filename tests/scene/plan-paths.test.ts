import { describe, expect, it } from 'vitest';
import { labelSpot } from '../../src/core/geometry.ts';
import type { Point } from '../../src/core/geometry.ts';
import { bandPath, planPaths, viewBoxAt } from '../../src/scene/plan-paths.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

describe('planPaths', () => {
  const paths = planPaths(smallPlan);

  it('keeps the drawing coordinates and turns y around', () => {
    expect(paths.spaces[0]?.outline).toBe('M0 0L6 0L6 -4L0 -4ZM2 -1L2.5 -1L2.5 -1.5L2 -1.5Z');
    expect(paths.walls).toBe('M5.95 0L5.95 -4L6.05 -4L6.05 0Z');
    expect(paths.bounds).toEqual({ minX: 0, minY: 0, maxX: 8, maxY: 4 });
  });

  it('draws each opening once, in the wall it belongs to', () => {
    expect(paths.openings).toEqual({ door: 'M6 -1L6 -2', window: '', shutter: '', open: '' });
    expect(paths.gaps).toBe('M5.945 -1L5.945 -2L6.055 -2L6.055 -1Z');
  });

  it('turns items around their middle', () => {
    // 0.6 m by 0.6 m at (1, 1), turned by 90 degrees.
    expect(paths.items).toBe('M0.7 -0.7L0.7 -1.3L1.3 -1.3L1.3 -0.7Z');
  });

  it('leaves out what the user rejected', () => {
    const rejected = planPaths({ ...smallPlan, walls: smallPlan.walls.map((w) => ({ ...w, status: 'rejected' as const })), spaces: smallPlan.spaces.slice(0, 1).map((s) => ({ ...s, status: 'rejected' as const })) });
    expect(rejected.walls).toBe('');
    expect(rejected.spaces).toEqual([]);
  });

  it('gives an empty plan a drawable size', () => {
    const empty = planPaths({ ...smallPlan, spaces: [], walls: [], columns: [], openings: [], items: [], virtualBoundaries: [], sensors: [] });
    expect(empty.bounds).toEqual({ minX: 0, minY: 0, maxX: 1, maxY: 1 });
  });
});

it('ignores a line without length', () => {
  expect(bandPath([[1, 1], [1, 1]], 0.2)).toBe('');
});

describe('labelSpot', () => {
  it('puts the label of an L-shaped space inside it', () => {
    const outline: Point[] = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]];
    const { at, widthM } = labelSpot([outline]);
    expect(at[0]).toBeCloseTo(1);
    expect(at[1]).toBeCloseTo(5);
    expect(widthM).toBeCloseTo(2);
  });

  it('avoids a hole in the middle', () => {
    const { at, widthM } = labelSpot([[[0, 0], [10, 0], [10, 10], [0, 10]], [[3, 3], [6, 3], [6, 7], [3, 7]]]);
    expect(at[0]).toBeCloseTo(8);
    expect(widthM).toBeCloseTo(4);
  });
});

describe('viewBoxAt', () => {
  const bounds = { minX: 0, minY: 0, maxX: 40, maxY: 20 };

  it('shows the whole plan with its margin', () => {
    expect(viewBoxAt(bounds, 1)).toEqual({ x: -1, y: -21, width: 42, height: 22 });
  });

  it('zooms in on a place', () => {
    expect(viewBoxAt(bounds, 0, 4, [20, 10])).toEqual({ x: 15, y: -12.5, width: 10, height: 5 });
  });

  it('stays on the plan when the place is in a corner', () => {
    expect(viewBoxAt(bounds, 0, 4, [40, 20])).toEqual({ x: 30, y: -20, width: 10, height: 5 });
  });
});
