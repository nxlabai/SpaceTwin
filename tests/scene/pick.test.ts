import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry.ts';
import { pick } from '../../src/scene/pick.ts';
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
