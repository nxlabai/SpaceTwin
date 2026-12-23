import { describe, expect, it } from 'vitest';
import type { CadDrawing } from '../../src/cad/drawing.ts';
import { SPLINE_TOLERANCE } from '../../src/cad/dxf/curves.ts';
import { readDxf } from '../../src/cad/dxf/read.ts';
import { flatten, sourcePath } from '../../src/cad/flatten.ts';
import type { FlatDrawing } from '../../src/cad/flatten.ts';
import { fixture, pieces } from './helpers.ts';

type Point = [number, number];
interface Expected {
  shapes: { path: string[]; type: string; layer: string; full?: true; samples?: Point[][]; curve?: Point[] }[];
  texts: { path: string[]; layer: string; at: Point }[];
}
/** Coordinates computed by ezdxf, an independent DXF library. See make_fixtures.py. */
const expected = JSON.parse(new TextDecoder().decode(fixture('plan.expected.json'))) as Expected;
const TOLERANCE_MM = 0.01;

const stretchPoints = (flat: FlatDrawing, j: number, steps: number): Point[] => {
  const s = [...flat.data.subarray(flat.stretchStart[j]!, flat.stretchStart[j + 1])];
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const f = i / steps;
    if (s.length === 4) return [s[0]! + (s[2]! - s[0]!) * f, s[1]! + (s[3]! - s[1]!) * f];
    const t = s[6]! + (s[7]! - s[6]!) * f;
    return [s[0]! + s[2]! * Math.cos(t) + s[4]! * Math.sin(t), s[1]! + s[3]! * Math.cos(t) + s[5]! * Math.sin(t)];
  });
};
const shapePoints = (flat: FlatDrawing, i: number, lineSteps: number, arcSteps: number): Point[][] =>
  Array.from({ length: flat.shapeStart[i + 1]! - flat.shapeStart[i]! }, (_, k) => {
    const j = flat.shapeStart[i]! + k;
    return stretchPoints(flat, j, flat.stretchStart[j + 1]! - flat.stretchStart[j]! === 4 ? lineSteps : arcSteps);
  });

/** Distance of points from a full ellipse, from its equation, because full curves may start anywhere. */
const fromEllipse = (flat: FlatDrawing, i: number, points: Point[]): number => {
  const [cx, cy, ux, uy, vx, vy] = flat.data.subarray(flat.stretchStart[flat.shapeStart[i]!]!) as unknown as [number, number, number, number, number, number];
  const det = ux * vy - uy * vx;
  return Math.max(...points.map(([x, y]) => {
    const [dx, dy] = [x - cx, y - cy];
    return Math.abs(Math.hypot((dx * vy - dy * vx) / det, (ux * dy - uy * dx) / det) - 1) * Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy));
  }));
};

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Largest distance from a point of one set to the nearest point of the other. */
const farthest = (from: Point[], to: Point[]) => Math.max(...from.map((p) => Math.min(...to.map((q) => distance(p, q)))));
const toSegments = (p: Point, chain: Point[]) => Math.min(...chain.slice(1).map((b, i) => {
  const a = chain[i]!;
  const length2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const f = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / length2));
  return distance(p, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
}));

describe.each([
  ['plan-r2000-cp949.dxf', 'euc-kr', 'AC1015'],
  ['plan-r2018-utf8.dxf', 'utf-8', 'AC1032'],
])('%s against ezdxf', async (name, encoding, version) => {
  const drawing: CadDrawing = await readDxf(pieces(fixture(name), 7));
  const flat = flatten(drawing);
  const byPath = new Map<string, number[]>();
  for (let i = 0; i < flat.shapeCount; i += 1) {
    const key = sourcePath(flat, flat.shapePlacement[i]!, flat.entities[flat.shapeEntity[i]!]!.handle).join('/');
    byPath.set(key, [...(byPath.get(key) ?? []), i]);
  }

  it('reads version, encoding and units', () => {
    expect([drawing.version, drawing.encoding, drawing.metresPerUnit]).toEqual([version, encoding, 0.001]);
  });

  it('finds the same number of objects of each type', () => {
    const count = (types: string[]) => Object.fromEntries([...new Set(types)].sort().map((t) => [t, types.filter((u) => u === t).length]));
    expect(count(Array.from(flat.shapeEntity, (e) => flat.entities[e]!.type))).toEqual(count(expected.shapes.map((s) => s.type)));
    expect(flat.texts).toHaveLength(expected.texts.length);
  });

  it('puts every shape on the same coordinates and layer', () => {
    let worst = 0;
    for (const e of expected.shapes) {
      // Array inserts repeat a path once per cell; the nearest candidate is the same cell.
      const candidates = byPath.get(e.path.join('/')) ?? [];
      const reference = e.samples?.flat() ?? e.curve!;
      const error = Math.min(...candidates.map((i) => {
        expect(drawing.layers[flat.shapeLayer[i]!]!.name).toBe(e.layer);
        if (e.full) return fromEllipse(flat, i, reference);
        if (e.samples) {
          const mine = shapePoints(flat, i, 4, 4);
          if (mine.length !== e.samples.length) return Infinity;
          return Math.max(farthest(mine.flat(), reference), farthest(reference, mine.flat()));
        }
        // Only splines are approximated. Measure the distance to the drawn line.
        const mine = shapePoints(flat, i, 1, 1).flat();
        const size = Math.hypot(...([0, 1] as const).map((k) => Math.max(...reference.map((p) => p[k])) - Math.min(...reference.map((p) => p[k]))));
        const off = Math.max(...reference.map((p) => toSegments(p, mine)));
        return off <= SPLINE_TOLERANCE * size ? 0 : off;
      }));
      if (error > TOLERANCE_MM) throw new Error(`${e.type} ${e.path.join('/')} is off by ${String(error)} mm`);
      worst = Math.max(worst, error);
    }
    expect(worst).toBeLessThanOrEqual(TOLERANCE_MM);
  });

  it('puts every text on the same place and layer', () => {
    for (const e of expected.texts) {
      const mine = flat.texts.filter((t) => sourcePath(flat, t.placement, t.handle).join('/') === e.path.join('/'));
      expect(mine).toHaveLength(1);
      expect(drawing.layers[mine[0]!.layer]!.name).toBe(e.layer);
      expect(distance([mine[0]!.x, mine[0]!.y], e.at)).toBeLessThanOrEqual(TOLERANCE_MM);
    }
  });

  it('decodes Korean names and text and removes formatting codes', () => {
    expect(drawing.layers.map((l) => l.name)).toContain('벽체');
    expect(new Set(flat.texts.map((t) => t.text))).toEqual(new Set(['실명', '회의실\nA1/2', '사무실-1', '60° Ø100', '300000']));
    expect(flat.texts.find((t) => t.tag === 'ROOM')?.text).toBe('사무실-1');
  });

  it('reports nothing but the point and hidden objects', () => {
    expect(drawing.issues.map((i) => [i.code, i.subject])).toEqual([['ignored', 'POINT']]);
    expect(flat.issues).toEqual([]);
    const hidden = Object.fromEntries([...flat.hidden].map(([l, n]) => [drawing.layers[l]!.name, n]));
    expect(hidden).toMatchObject({ FROZEN: 1 });
  });
});
