import { describe, expect, it } from 'vitest';
import { placeLabels, textWidth } from '../../src/scene/labels.ts';
import type { Label, LabelRequest } from '../../src/scene/labels.ts';

const ask = (id: string, text: string, more: Partial<LabelRequest> = {}): LabelRequest => ({ id, text, at: [0, 0], widthM: 10, heightM: 10, weight: 1, ...more });
const boxOf = ({ lines, at: [x, y], upright }: Label, size: number) => {
  const [long, thick] = [Math.max(...lines.map(textWidth)) * size, lines.length * 1.2 * size];
  const [w, h] = upright ? [thick, long] : [long, thick];
  return [x - w / 2, y - h / 2, x + w / 2, y + h / 2] as const;
};

describe('names on the plan', () => {
  it('stand in the middle of their rooms', () => {
    expect(placeLabels([ask('a', '회의실', { at: [3, 4] })], 1)).toEqual([{ id: 'a', lines: ['회의실'], at: [3, 4], upright: false }]);
  });
  it('are written in two lines when one is too long', () => {
    expect(placeLabels([ask('a', '대외협력 지원부서', { widthM: 5 })], 1)[0]?.lines).toEqual(['대외협력', '지원부서']);
  });
  it('are turned in a narrow corridor, and left out where they fit neither way', () => {
    expect(placeLabels([ask('a', '긴복도', { widthM: 2, heightM: 20 })], 1)[0]?.upright).toBe(true);
    expect(placeLabels([ask('a', '긴복도', { widthM: 2, heightM: 2 })], 1)).toEqual([]);
  });
  it('make way for a name that matters more', () => {
    const [first, second] = placeLabels([ask('small', '창고'), ask('large', '생산홀', { weight: 9 })], 1);
    expect([first?.id, first?.at]).toEqual(['large', [0, 0]]);
    expect(second?.at[1]).not.toBe(0);
  });
  it('never cover each other', () => {
    const many = Array.from({ length: 200 }, (_, i) => ask(`s${String(i)}`, i % 3 === 0 ? '대외협력 지원부서' : '회의실', { at: [(i % 20) * 2.3, Math.floor(i / 20) * 1.7], widthM: 4 + (i % 5), heightM: 1 + (i % 7), weight: i % 11 }));
    const size = 0.8;
    const boxes = placeLabels(many, size).map((l) => boxOf(l, size));
    expect(boxes.length).toBeGreaterThan(20);
    boxes.forEach(([ax, ay, bx, by], i) => {
      for (const [cx, cy, dx, dy] of boxes.slice(i + 1)) expect(ax >= dx - 1e-9 || bx <= cx + 1e-9 || ay >= dy - 1e-9 || by <= cy + 1e-9).toBe(true);
    });
  });
});
