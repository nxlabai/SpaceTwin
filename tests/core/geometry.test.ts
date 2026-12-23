import { describe, expect, it } from 'vitest';
import { areaWithHolesM2, perimeterM, polygonAreaM2, sharedAreaM2 } from '../../src/core/geometry.ts';
import type { Point } from '../../src/core/geometry.ts';

const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const rotated = (points: Point[], degrees: number): Point[] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return points.map(([x, y]) => [c * x - s * y, s * x + c * y]);
};

it('measures an outline whatever its orientation', () => {
  expect(polygonAreaM2(box(0, 0, 5, 4))).toBe(20);
  expect(polygonAreaM2(box(0, 0, 5, 4).reverse())).toBe(20);
  expect(perimeterM(box(0, 0, 5, 4))).toBe(18);
  expect(areaWithHolesM2(box(0, 0, 5, 4), [box(1, 1, 1, 1), box(3, 1, 1, 2)])).toBe(17);
});

describe('shared area', () => {
  it.each<[string, Point[][], Point[][], number]>([
    ['equal regions', [box(0, 0, 2, 3)], [box(0, 0, 2, 3)], 6],
    ['overlap with edges on one line', [box(0, 0, 2, 1)], [box(1, 0, 2, 1)], 1],
    ['neighbours that share a wall line', [box(0, 0, 2, 1)], [box(2, 0, 2, 1)], 0],
    ['separate regions', [box(0, 0, 1, 1)], [box(5, 5, 1, 1)], 0],
    ['a region inside another', [box(0, 0, 9, 9)], [box(1, 1, 2, 2)], 4],
    ['a region in the hole of another', [box(0, 0, 9, 9), box(1, 1, 2, 2)], [box(1, 1, 2, 2)], 0],
    ['crossing edges', [box(-1, -1, 2, 2)], [rotated(box(-1, -1, 2, 2), 45)], 8 * (Math.SQRT2 - 1)],
  ])('of %s', (_, a, b, area) => {
    expect(sharedAreaM2(a, b)).toBeCloseTo(area, 9);
    expect(sharedAreaM2(b, a)).toBeCloseTo(area, 9);
    // The strips are horizontal, so turn the pair to rule out luck with axis-parallel edges.
    expect(sharedAreaM2(a.map((r) => rotated(r, 17)), b.map((r) => rotated(r, 17)))).toBeCloseTo(area, 9);
  });
});
