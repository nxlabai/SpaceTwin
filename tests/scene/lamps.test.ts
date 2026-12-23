import { describe, expect, it } from 'vitest';
import type { FloorPlan } from '../../src/core/schema/index.ts';
import { glowsOf, tintOf } from '../../src/scene/lamps.ts';
import { pick, pickSeen } from '../../src/scene/pick.ts';
import { planMeshes } from '../../src/scene/plan-mesh.ts';
import { planPaths } from '../../src/scene/plan-paths.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

const [chair] = smallPlan.items as [FloorPlan['items'][number]];
const lamp: FloorPlan['items'][number] = {
  ...chair, id: 'I2', category: 'lighting', definitionId: 'catalogue:led-panel', model: 'led-panel', positionM: [1, 1, 2.65], widthM: 0.6, depthM: 0.6, heightM: { basis: 'assumed', value: 0.05, rule: 'test' },
  light: { fluxLm: { basis: 'user', value: 3000 }, colourK: { basis: 'user', value: 3000 } },
};
const lit: FloorPlan = { ...smallPlan, items: [chair, lamp] };
/** The boundary leads outdoors, and the door is no opening for light here. */
const areaOf = (floor: Float32Array) => {
  let area = 0;
  for (let i = 0; i < floor.length; i += 6) {
    const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0] = floor.subarray(i, i + 6);
    area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return area;
};

describe('light of the lamps', () => {
  it('falls on the floor of its own room only', () => {
    const [glow, ...others] = glowsOf(lit);
    expect(others).toEqual([]);
    expect(areaOf(glow!.floor)).toBeCloseTo(23.75, 3);
    expect([...glow!.lamps]).toEqual([1, 1, expect.closeTo(2.675, 5), 3000]);
  });

  it('goes on into a space that no wall keeps apart', () => {
    const open: FloorPlan = { ...lit, virtualBoundaries: [{ id: 'V2', status: 'auto', lineM: [[6, 0], [6, 4]], joins: ['L01-A101', 'L01-A102'] }] };
    expect(areaOf(glowsOf(open)[0]!.floor)).toBeCloseTo(23.75 + 8, 3);
  });

  it('is missing without lamps, so that the picture stays as it was', () => {
    expect(glowsOf(smallPlan)).toEqual([]);
    expect(glowsOf({ ...lit, items: [{ ...lamp, status: 'rejected' }] })).toEqual([]);
    expect(planMeshes(smallPlan).lamps.position).toHaveLength(0);
  });

  it('is warmer at a lower colour temperature, and never brighter for its colour', () => {
    const [warm, cold] = [tintOf(2700), tintOf(6500)];
    expect(warm[0] / warm[2]).toBeGreaterThan(cold[0] / cold[2]);
    for (const [r, g, b] of [warm, cold, tintOf(100), tintOf(20000)]) expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeCloseTo(1, 6);
  });
});

describe('lamps on the plan', () => {
  it('are bodies of their own, under the ceiling or the height the picture ends at', () => {
    const { lamps, items } = planMeshes(lit);
    const zs = [...lamps.position].filter((_, i) => i % 3 === 2);
    expect([Math.min(...zs), Math.max(...zs)]).toEqual([expect.closeTo(2.6, 5), expect.closeTo(2.65, 5)]);
    expect(items.position).toHaveLength(planMeshes(smallPlan).items.position.length);
  });

  it('are lines of their own', () => {
    expect(planPaths(lit).items).toBe(planPaths(smallPlan).items);
    expect(planPaths(lit).lamps).not.toBe('');
  });

  it('are picked before what is below them, unless they are hidden', () => {
    const smaller = { ...lit, items: [chair, { ...lamp, widthM: 0.3 }] };
    expect(pick(smaller, [1, 1], 0.1, { openings: true, items: true, lamps: true })).toBe('I2');
    expect(pick(smaller, [1, 1], 0.1, { openings: true, items: true, lamps: false })).toBe('I1');
    expect(pick(smaller, [1, 1], 0.1, { openings: true, items: false, lamps: true })).toBe('I2');
    // From the side, only what is seen of the lamp means the lamp.
    expect(pickSeen(smaller, { at: [1, 1], heightM: 2.6, facing: null, surface: 'glow' }, 0.1)).toBe('I2');
    expect(pickSeen(smaller, { at: [1, 1], heightM: 0.45, facing: null, surface: 'seat' }, 0.1)).toBe('I1');
  });
});
