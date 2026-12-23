import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry.ts';
import type { FloorPlan } from '../../src/core/schema/index.ts';
import { besideItem, lampRows, settle } from '../../src/scene/place.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

const desk = { widthM: 1.4, depthM: 0.7, rotationDeg: 0 };
const near = ([x, y]: Point) => [expect.closeTo(x, 6), expect.closeTo(y, 6)];
const [office, corridor] = smallPlan.spaces as [FloorPlan['spaces'][number], FloorPlan['spaces'][number]];
const [chair] = smallPlan.items as [FloorPlan['items'][number]];

describe('settle', () => {
  it('takes an item to the wall and into the corner', () => {
    expect(settle(smallPlan, desk, [4, 3.5], 0.3)).toEqual(near([4, 3.65]));
    expect(settle(smallPlan, desk, [5.2, 3.5], 0.3)).toEqual(near([5.3, 3.65]));
    expect(settle(smallPlan, { ...desk, rotationDeg: 90 }, [5.5, 3], 0.3)).toEqual(near([5.65, 3]));
  });

  it('takes it beside its neighbour, but not beside itself', () => {
    // Both in line with it and touching it.
    expect(settle(smallPlan, { widthM: 0.6, depthM: 0.6, rotationDeg: 0 }, [1.62, 1.04], 0.1)).toEqual(near([1.6, 1]));
    expect(settle(smallPlan, chair, [1.05, 1.05], 0.1, [chair.id])).toEqual([1.05, 1.05]);
  });

  it('leaves it alone in the middle, at an angle and outside', () => {
    expect(settle(smallPlan, desk, [4, 2.4], 0.3)).toEqual([4, 2.4]);
    expect(settle(smallPlan, { ...desk, rotationDeg: 30 }, [4, 3.5], 0.3)).toEqual([4, 3.5]);
    expect(settle(smallPlan, desk, [20, 20], 0.3)).toEqual([20, 20]);
  });
});

describe('besideItem', () => {
  it('finds free floor in the room', () => {
    expect(besideItem(smallPlan, chair)).toEqual(near([1, 1.7]));
    const second = { ...chair, id: 'I2', positionM: [1, 1.7, 0] as [number, number, number] };
    expect(besideItem({ ...smallPlan, items: [chair, second] }, chair)).toEqual(near([1, 0.3]));
  });
});

describe('lampRows', () => {
  it('spreads lamps evenly, half a step from the walls', () => {
    const { placesM, rotationDeg } = lampRows(office, 2);
    expect(rotationDeg).toBe(0);
    expect(placesM).toHaveLength(6);
    expect(placesM.map((p) => p[0]).toSorted((a, b) => a - b)).toEqual([1, 1, 3, 3, 5, 5]);
  });

  it('turns the rows with the room, and puts one lamp into a small one', () => {
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const turned = { ...corridor, outlineM: corridor.outlineM.map(([x, y]): [number, number] => [x * c - y * s, x * s + y * c]) };
    // The longer side of the corridor runs along y.
    expect(lampRows(turned, 2).rotationDeg).toBeCloseTo(120, 6);
    expect(lampRows(turned, 2).placesM).toHaveLength(2);
    expect(lampRows(corridor, 50).placesM).toEqual([near([7, 2])]);
  });
});
