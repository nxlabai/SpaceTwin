import { describe, expect, it } from 'vitest';
import { overlay, ringsOf } from '../../src/cad/edits/polygon.ts';
import type { Overlay } from '../../src/cad/edits/polygon.ts';
import { areaWithHolesM2, contains, sharedAreaM2 } from '../../src/core/geometry.ts';
import type { Point, Region } from '../../src/core/geometry.ts';
import { outlineIssues } from '../../src/core/schema/common.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const areas = (r: Overlay) => r.pieces.map((p) => Math.round(areaWithHolesM2(p.outline, p.holes) * 1e4) / 1e4);
const any = (inside: readonly boolean[]) => inside.some(Boolean);
const first = ([a, ...rest]: readonly boolean[]) => a === true && !rest.some(Boolean);

describe('combining outlines', () => {
  it('joins two rooms along a shared edge, whatever their direction and corners', () => {
    const r = overlay([[box(0, 0, 4, 3)], [[...box(4, 1, 6, 2.5)].reverse()]], any);
    expect(areas(r)).toEqual([15]);
    expect(r.pieces[0]?.outline).toHaveLength(8);
  });

  it('joins edges that differ by less than the thickness of a line', () => {
    const r = overlay([[box(0, 0, 4, 3)], [box(4.0003, 0, 6, 3)]], any);
    expect(r.pieces).toHaveLength(1);
    expect(r.pieces[0]).toMatchObject({ holes: [] });
    expect(r.pieces[0]?.outline).toHaveLength(4);
  });

  it('keeps rooms apart that touch at a corner or not at all', () => {
    expect(areas(overlay([[box(0, 0, 1, 1)], [box(1, 1, 3, 2)]], any))).toEqual([2, 1]);
    expect(areas(overlay([[box(0, 0, 1, 1)], [box(2, 0, 3, 2)]], any))).toEqual([2, 1]);
  });

  it('takes a shape out of a room and leaves a hole, a notch or two parts', () => {
    const room: Region = [box(0, 0, 10, 4)];
    const hole = overlay([room, [box(2, 1, 3, 2)]], first);
    expect(areas(hole)).toEqual([39]);
    expect(hole.pieces[0]?.holes).toHaveLength(1);
    expect(overlay([room, [box(2, -1, 3, 2)]], first).pieces[0]).toMatchObject({ holes: [] });
    expect(areas(overlay([room, [box(6, -1, 6.1, 5)]], first))).toEqual([24, 15.6]);
  });

  it('closes a ring of rooms around a hole', () => {
    const r = overlay([[box(0, 0, 3, 1)], [box(0, 2, 3, 3)], [box(0, 0.5, 1, 2.5)], [box(2, 1, 3, 2)]], any);
    expect(areas(r)).toEqual([8]);
    expect(r.pieces[0]?.holes).toHaveLength(1);
  });
});

describe('cutting outlines', () => {
  const room: Region = [box(0, 0, 10, 4), box(4, 1.5, 5, 2.5)];

  it('divides a room and reports the line between the parts with its sides', () => {
    const r = overlay([room], any, [[[7, -1], [7, 5]]]);
    expect(areas(r)).toEqual([27, 12]);
    // Going up, the larger part is on the left.
    expect(r.seams).toEqual([{ line: [[7, 0], [7, 4]], left: 0, right: 1 }]);
  });

  it('cuts through a hole in two stretches', () => {
    const r = overlay([room], any, [[[4.5, -1], [4.5, 5]]]);
    expect(r.pieces.map((p) => p.holes.length)).toEqual([0, 0]);
    expect(r.seams.map((s) => s.line)).toEqual([[[4.5, 0], [4.5, 1.5]], [[4.5, 2.5], [4.5, 4]]]);
  });

  it('follows a line with corners', () => {
    const r = overlay([room], any, [[[7, 5], [7, 2]], [[7, 2], [11, 2]]]);
    expect(areas(r)).toEqual([33, 6]);
    expect(r.seams.map((s) => s.line)).toEqual([[[7, 4], [7, 2], [10, 2]]]);
  });

  it.each<[string, readonly (readonly [Point, Point])[]]>([
    ['ends in the open', [[[7, -1], [7, 3]]]],
    ['only reaches a hole', [[[4.5, -1], [4.5, 1.5]]]],
    ['stands in the open', [[[7, 1], [8, 2]]]],
    ['misses the room', [[[20, 0], [20, 5]]]],
  ])('leaves the room alone when the line %s', (_, cuts) => {
    const r = overlay([room], any, cuts);
    expect(areas(r)).toEqual([39]);
    expect(r).toMatchObject({ seams: [], pieces: [{ holes: [{}] }] });
  });

  it('gives valid outlines whose areas add up for lines in any direction', () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 300; k += 1) {
      const n = 3 + Math.floor(random() * 9);
      const star = (cx: number, cy: number): Point[] => Array.from({ length: n }, (_, i): Point => {
        const [angle, r] = [((i + random() * 0.8) * 2 * Math.PI) / n, 1 + random() * 3];
        return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
      });
      const [a, b] = [star(0, 0), star(random() * 4, random() * 4)];
      const [whole, shared] = [areaWithHolesM2(a), sharedAreaM2([a], [b])];
      const sum = (r: Overlay) => r.pieces.reduce((total, p) => total + areaWithHolesM2(p.outline, p.holes), 0);
      const ends = Array.from({ length: 4 }, (): Point => [random() * 10 - 5, random() * 10 - 5]);
      const cut = overlay([[a]], any, [[ends[0]!, ends[1]!], [ends[1]!, ends[2]!], [ends[2]!, ends[3]!]]);
      expect(sum(cut)).toBeCloseTo(whole, 1);
      expect(sum(overlay([[a], [b]], any))).toBeCloseTo(whole + areaWithHolesM2(b) - shared, 1);
      expect(sum(overlay([[a], [b]], first))).toBeCloseTo(whole - shared, 1);
      for (const p of cut.pieces) expect(outlineIssues(p.outline, p.holes)).toEqual([]);
      for (const s of cut.seams) {
        const [p, q] = [s.line[0]!, s.line[1]!];
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (length < 0.05) continue;
        const beside = (sign: number): Point => [(p[0] + q[0]) / 2 - (sign * (q[1] - p[1]) * 0.002) / length, (p[1] + q[1]) / 2 + (sign * (q[0] - p[0]) * 0.002) / length];
        expect(contains(ringsOf(cut.pieces[s.left]!), beside(1))).toBe(true);
        expect(contains(ringsOf(cut.pieces[s.right]!), beside(-1))).toBe(true);
      }
    }
  });
});
