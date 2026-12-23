import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry.ts';
import { footprint } from '../../src/scene/footprint.ts';
import { pick, pickSeen } from '../../src/scene/pick.ts';
import type { Hit } from '../../src/scene/pick.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

const all = { openings: true, items: true };
const at = (p: Point, reachM = 0.1, shown = all, plan = smallPlan) => pick(plan, p, reachM, shown);

describe('pick', () => {
  it('takes what lies on a space before the space', () => {
    expect(at([4, 3])).toBe('L01-A101');
    expect(at([7, 2])).toBe('L01-A102');
    expect(at([1, 1.2])).toBe('I1');
    expect(at([2.2, 1.2])).toBe('C1');
    expect(at([6, 3])).toBe('W1');
    expect(at([6.02, 1.5])).toBe('D1');
    expect(at([7.95, 2])).toBe('V1');
    expect(at([20, 20])).toBeNull();
  });

  it('reaches further when the plan is shown smaller, and less far for walls', () => {
    expect(at([5.8, 1.5])).toBe('L01-A101');
    expect(at([5.8, 1.5], 0.3)).toBe('D1');
    expect(at([5.85, 3], 0.1)).toBe('L01-A101');
    expect(at([5.85, 3], 0.3)).toBe('W1');
  });

  it('finds an outer wall from outside, where there is no space', () => {
    const alone = { ...smallPlan, spaces: smallPlan.spaces.slice(0, 1), virtualBoundaries: [] };
    expect(at([6.3, 3], 0.3, all, alone)).toBe('W1');
  });

  it('leaves out what is hidden or excluded', () => {
    const hidden = { openings: false, items: false };
    expect(at([1, 1.2], 0.1, hidden)).toBe('L01-A101');
    expect(at([6, 1.5], 0.1, hidden)).toBe('W1');
    const without = { ...smallPlan, spaces: smallPlan.spaces.map((s) => ({ ...s, status: 'rejected' as const })) };
    expect(at([4, 3], 0.1, all, without)).toBeNull();
  });

  it('knows how an item is turned', () => {
    const turned = { ...smallPlan, items: smallPlan.items.map((i) => ({ ...i, widthM: 2, depthM: 0.2, rotationDeg: 45 })) };
    expect(at([1.6, 1.6], 0.1, all, turned)).toBe('I1');
    expect(at([1.6, 0.4], 0.1, all, turned)).toBe('L01-A101');
  });
});

describe('pickSeen', () => {
  const seen = (hit: Partial<Hit> & Pick<Hit, 'at'>, reachM = 0.05) => pickSeen(smallPlan, { heightM: 0, facing: null, surface: 'floor-carpet', ...hit }, reachM);

  it('takes the space whose floor is seen', () => {
    expect(seen({ at: [4, 3] })).toBe('L01-A101');
    expect(seen({ at: [7, 2] })).toBe('L01-A102');
  });
  it('takes the wall whose side is seen, not the space in front of it', () => {
    // The wall W1 is 0.1 m thick around x = 6, and its left side faces the space on the left.
    expect(seen({ at: [5.95, 3.5], heightM: 1.4, facing: [-1, 0], surface: 'wall' })).toBe('W1');
    expect(seen({ at: [6.05, 3.5], heightM: 1.4, facing: [1, 0], surface: 'wall' })).toBe('W1');
  });
  it('takes a column and an item by any of their sides', () => {
    expect(seen({ at: [1.3, 1], heightM: 0.5, facing: [1, 0], surface: 'wood' })).toBe('I1');
    expect(seen({ at: [1, 1], heightM: 0.72, surface: 'wood' })).toBe('I1');
    const [column] = smallPlan.columns;
    const [x, y] = column?.outlineM[0] ?? [0, 0];
    expect(seen({ at: [x, y + 0.05], heightM: 2, facing: [-1, 0], surface: 'column' })).toBe('C1');
  });
  it('takes the door by its leaf, which stands open beside the gap', () => {
    expect(seen({ at: [5.4, 1.1], heightM: 1, facing: [0, 1], surface: 'door' })).toBe('D1');
    // Too far away to belong to a door.
    expect(seen({ at: [3, 3], heightM: 1, facing: [0, 1], surface: 'door' })).toBe('L01-A101');
  });
});

describe('footprint', () => {
  it('gives the floor under every element', () => {
    expect(footprint(smallPlan, 'L01-A101')?.[0]).toEqual(smallPlan.spaces[0]?.outlineM);
    expect(footprint(smallPlan, 'C1')).toEqual([smallPlan.columns[0]?.outlineM]);
    expect(footprint(smallPlan, 'V1')).toEqual([smallPlan.virtualBoundaries[0]?.lineM]);
    const xs = (id: string) => (footprint(smallPlan, id)?.[0] ?? []).map((p) => p[0]);
    expect([Math.min(...xs('W1')), Math.max(...xs('W1'))]).toEqual([5.95, 6.05]);
    // The door is as thick as its wall.
    expect([Math.min(...xs('D1')), Math.max(...xs('D1'))]).toEqual([5.95, 6.05]);
    const [item] = smallPlan.items;
    expect(Math.max(...xs('I1')) - Math.min(...xs('I1'))).toBeCloseTo(item?.widthM ?? NaN, 6);
    expect(footprint(smallPlan, 'nothing')).toBeNull();
  });
});
