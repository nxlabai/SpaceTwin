import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry.ts';
import { Grid } from '../../src/cad/recognize/grid.ts';
import { findNecks } from '../../src/cad/recognize/necks.ts';

/** A hall with closed rooms in it, each with one gap of a given width. */
const hall = (width: number, height: number, gaps: readonly number[]) => {
  const grid = new Grid([-1, -1, width + 1, height + 1], 0.02);
  const box = (x0: number, y0: number, x1: number, y1: number, gap = 0) => {
    const middle = (x0 + x1) / 2;
    grid.line([x0, y0], [middle - gap / 2, y0]);
    grid.line([middle + gap / 2, y0], [x1, y0]);
    grid.line([x1, y0], [x1, y1]);
    grid.line([x1, y1], [x0, y1]);
    grid.line([x0, y1], [x0, y0]);
  };
  box(0, 0, width, height);
  const rooms = gaps.map((gap, i) => {
    const x = 3 + i * 12;
    box(x, 20, x + 8, 28, gap);
    return { gap, door: [x + 4, 20] as Point, seed: [x + 4, 24] as Point };
  });
  const regions = grid.regions();
  const seeds: Point[] = [[width / 2, 5], ...rooms.map((r) => r.seed)];
  return { rooms, necks: findNecks(regions, regions.at(seeds[0] ?? [0, 0]) ?? -1, seeds) };
};

describe('findNecks', () => {
  // The hall has several times more cells than one search looks at, so the first search takes larger steps.
  it.each([['small', 64, 40], ['large', 130, 90]])('finds the gap of every room in a %s hall, also narrow cracks', (_, width, height) => {
    const { rooms, necks } = hall(width, height, [0.08, 0.14, 0.9, 1.5, 0.3]);
    expect(necks).toHaveLength(rooms.length);
    for (const [i, room] of rooms.entries()) {
      const neck = necks.find((n) => n.between.includes(i + 1));
      expect(neck?.between).toContain(0);
      expect(Math.abs((neck?.widthM ?? 9) - room.gap)).toBeLessThan(0.1);
      expect(Math.hypot((neck?.at[0] ?? 99) - room.door[0], (neck?.at[1] ?? 99) - room.door[1])).toBeLessThan(0.3);
    }
  });
});
