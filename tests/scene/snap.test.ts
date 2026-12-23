import { describe, expect, it } from 'vitest';
import { linesBounds } from '../../src/scene/plan-paths.ts';
import { planLines, snap, wallLines } from '../../src/scene/snap.ts';
import { smallPlan } from '../fixtures/small-plan.ts';

const lines = [planLines(smallPlan)];

describe('snap', () => {
  it('goes to a corner first, then to a line', () => {
    expect(snap(lines, [5.9, 0.08], 0.2)).toEqual({ at: [6, 0], to: 'corner' });
    expect(snap(lines, [3, 0.1], 0.2)).toEqual({ at: [3, 0], to: 'line' });
    expect(snap(lines, [3, 2], 0.2)).toEqual({ at: [3, 2], to: 'free' });
  });

  it('goes straight on from the last point, up to the line it meets', () => {
    expect(snap(lines, [4, 2.05], 0.2, [3, 2])).toEqual({ at: [4, 2], to: 'straight' });
    expect(snap(lines, [3.05, 3], 0.2, [3, 2])).toEqual({ at: [3, 3], to: 'straight' });
    expect(snap(lines, [3.05, 3.9], 0.2, [3, 2])).toEqual({ at: [3, 3.9], to: 'straight' });
    expect(snap(lines, [4, 3], 0.2, [3, 2]).to).toBe('free');
  });

  it('looks at the drawing as well as the plan', () => {
    expect(snap([...lines, Float32Array.from([3, 2.5, 3.5, 2.5])], [3.1, 2.45], 0.2)).toEqual({ at: [3, 2.5], to: 'corner' });
  });

  it('does not go to what was excluded', () => {
    const without = { ...smallPlan, spaces: smallPlan.spaces.map((s) => ({ ...s, status: 'rejected' as const })) };
    expect(snap([planLines(without)], [3, 0.1], 0.2).to).toBe('free');
  });
});

describe('snap on a grid', () => {
  it('gives round sizes where no line holds the point', () => {
    expect(snap([], [3.04, 1.97], 0.2, undefined, 0.1)).toEqual({ at: [3, 2], to: 'free' });
    expect(snap([], [4.04, 2.05], 0.2, [3, 2], 0.1)).toEqual({ at: [4, 2], to: 'straight' });
  });

  it('stays on a line and moves only along it', () => {
    const line = [Float32Array.from([0, 0.25, 6, 0.25])];
    expect(snap(line, [3.04, 0.3], 0.2, undefined, 0.1)).toEqual({ at: [3, 0.25], to: 'line' });
    expect(snap(line, [6.04, 0.25], 0.01, undefined, 0.1).to).toBe('free');
  });
});

describe('wallLines', () => {
  const [wall] = smallPlan.walls;
  if (!wall) throw new Error('No wall');
  const thick = { basis: 'user' as const, value: 0.2 };
  // Walls reach over the corner by half of their thickness, as those of a drawn room do.
  const walls = [
    { ...wall, id: 'A', axisM: [[-0.1, 0], [4.1, 0]] as typeof wall.axisM, thicknessM: thick },
    { ...wall, id: 'B', axisM: [[4, -0.1], [4, 3.1]] as typeof wall.axisM, thicknessM: thick },
  ];
  const ends = (list: typeof walls) => [...wallLines({ ...smallPlan, walls: list })].map((v) => Math.round(v * 1000) / 1000);

  it('end where the middles of two walls meet', () => {
    expect(ends(walls)).toEqual([-0.1, 0, 4, 0, 4, 0, 4, 3.1]);
  });

  it('are left as they are where walls only cross or run along each other', () => {
    const cross = [walls[0]!, { ...walls[1]!, axisM: [[2, -2], [2, 2]] as typeof wall.axisM }];
    expect(ends(cross)).toEqual([-0.1, 0, 4.1, 0, 2, -2, 2, 2]);
    expect(ends([walls[0]!, { ...walls[0]!, id: 'C', status: 'rejected' as unknown as typeof wall.status }])).toEqual([-0.1, 0, 4.1, 0]);
  });
});

describe('linesBounds', () => {
  const plan = Array.from({ length: 400 }, (_, i) => [i % 20, Math.floor(i / 20), (i % 20) + 1, Math.floor(i / 20)]).flat();

  it('covers the drawing', () => {
    expect(linesBounds(Float32Array.from(plan))).toEqual({ minX: 0, minY: 0, maxX: 20, maxY: 19 });
    expect(linesBounds(Float32Array.from([1, 2, 3, 4]))).toEqual({ minX: 1, minY: 2, maxX: 3, maxY: 4 });
    expect(linesBounds(new Float32Array())).toBeNull();
  });

  it('leaves out a few lines far away', () => {
    const box = linesBounds(Float32Array.from([...plan, -5000, -5000, -4999, -5000]));
    expect(box?.minX).toBeGreaterThanOrEqual(0);
    expect(box?.maxX).toBe(20);
  });
});
