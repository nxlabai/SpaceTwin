import type { Entity, ShapeEntity, Stretch } from '../drawing.ts';
import { applyPoint, multiply, objectAxes, translation } from '../matrix.ts';
import type { Matrix, Vec3 } from '../matrix.ts';
import { arc, ellipse, endAfter, line, outline, radians, splinePoints } from './curves.ts';
import { BadRecord, joined } from './record.ts';
import type { TagRecord } from './record.ts';
import { plainMText, plainText } from './text.ts';

/** Fields that every entity shares, resolved by the reader. */
export interface Common {
  readonly type: string;
  readonly handle: string;
  readonly layer: number;
  readonly hidden: boolean;
}
type Parsed = Entity | null;
type Parser = (record: TagRecord, common: Common, note: (code: 'approximated' | 'tilted') => void) => Parsed;

const Z_UP: Vec3 = [0, 0, 1];
const extrusionOf = (r: TagRecord): Vec3 => r.point(210, Z_UP);
const TURN = 2 * Math.PI;

const shape = (common: Common, stretches: readonly Stretch[], fill?: ShapeEntity['fill']): ShapeEntity => ({
  ...common, kind: 'shape', stretches, ...(fill ? { fill } : {}),
});

const text: Parser = (r, common) => {
  const axes = objectAxes(extrusionOf(r));
  // Any alignment except "left on the baseline" is measured from the second point.
  const aligned = (r.number(72, 0) !== 0 || r.number(common.type === 'TEXT' ? 73 : 74, 0) !== 0) && r.codes.includes(11);
  const rotation = radians(r.number(50, 0));
  const height = r.number(40);
  const [c, s] = [Math.cos(rotation) * height, Math.sin(rotation) * height];
  const [along, up] = [applyPoint(axes, [c, s, 0]), applyPoint(axes, [-s, c, 0])];
  const base = { ...common, kind: 'text' as const, text: plainText(joined(r, 1, 1)), at: applyPoint(axes, r.point(aligned ? 11 : 10)), along, up };
  return common.type === 'TEXT' ? base : { ...base, tag: r.name(2) };
};

/** Pieces of a HATCH boundary, read in file order because the codes repeat with different meanings. */
class Cursor {
  readonly #r: TagRecord;
  #i: number;

  constructor(r: TagRecord, start: number) {
    this.#r = r;
    this.#i = start;
  }

  /** Value of the next tag with this code. */
  next(code: number): number {
    const i = this.#r.codes.indexOf(code, this.#i);
    if (i < 0) throw new BadRecord(`group ${String(code)} is missing`);
    this.#i = i + 1;
    return this.#r.numberAt(i);
  }

  /** Value of the following tag if it has this code, otherwise the default. */
  optional(code: number, fallback: number): number {
    return this.#r.codes[this.#i] === code ? this.next(code) : fallback;
  }

  count(code: number): number {
    const n = this.next(code);
    // A count cannot exceed the tags that are left. This also stops absurd values from corrupt files.
    if (!Number.isInteger(n) || n < 0 || n > this.#r.codes.length) throw new BadRecord(`group ${String(code)} is not a count`);
    return n;
  }
}

const hatch: Parser = (r, common) => {
  const axes = objectAxes(extrusionOf(r));
  const z = r.number(30, 0);
  const cursor = new Cursor(r, r.codes.indexOf(91));
  const stretches: Stretch[] = [];
  const at = (code: number): Vec3 => [cursor.next(code), cursor.next(code + 10), z];

  for (let path = cursor.count(91); path > 0; path -= 1) {
    if ((cursor.next(92) & 2) !== 0) {
      const curved = cursor.next(72) !== 0;
      const closed = cursor.next(73) !== 0;
      const [points, bulges]: [Vec3[], number[]] = [[], []];
      for (let n = cursor.count(93); n > 0; n -= 1) {
        points.push(at(10));
        bulges.push(curved ? cursor.optional(42, 0) : 0);
      }
      stretches.push(...outline(points, bulges, closed, axes));
      continue;
    }
    for (let edges = cursor.count(93); edges > 0; edges -= 1) {
      const kind = cursor.next(72);
      if (kind === 1) {
        stretches.push(line(applyPoint(axes, at(10)), applyPoint(axes, at(11))));
      } else if (kind === 2 || kind === 3) {
        const centre = at(10);
        const major: Vec3 = kind === 3 ? at(11) : [cursor.next(40), 0, 0];
        const ratio = kind === 3 ? cursor.next(40) : 1;
        // Unlike the ELLIPSE entity, an elliptic edge stores true angles, as ezdxf also reads them.
        const parameter = (degrees: number) => Math.atan2(Math.sin(radians(degrees)) / ratio, Math.cos(radians(degrees)));
        const [a, b] = [parameter(cursor.next(50)), parameter(cursor.next(51))];
        // Clockwise edges store their angles mirrored.
        const turn = cursor.next(73) !== 0 ? 1 : -1;
        const flat: Vec3 = [major[0], major[1], 0];
        const minor: Vec3 = [-major[1] * ratio, major[0] * ratio, 0];
        stretches.push(ellipse(
          applyPoint(axes, centre), applyPoint(axes, flat), applyPoint(axes, minor), turn * a, turn * endAfter(a, b),
        ));
      } else if (kind === 4) {
        const degree = cursor.next(94);
        const rational = cursor.next(73) !== 0;
        cursor.next(74);
        const [knotCount, controlCount] = [cursor.count(95), cursor.count(96)];
        const knots = Array.from({ length: knotCount }, () => cursor.next(40));
        const [control, weights]: [Vec3[], number[]] = [[], []];
        for (let n = controlCount; n > 0; n -= 1) {
          control.push(applyPoint(axes, at(10)));
          weights.push(rational ? cursor.optional(42, 1) : 1);
        }
        stretches.push(...outline(splinePoints(degree, knots, control, weights), [], false, objectAxes(Z_UP)));
      } else {
        throw new BadRecord('unknown hatch edge');
      }
    }
  }
  return shape(common, stretches, { solid: r.number(70, 0) === 1, pattern: r.name(2) });
};

/** Lines of an MLINE. Walls are often drawn with it. */
const mline: Parser = (r, common) => {
  const elements = r.number(73);
  const closed = (r.number(71, 0) & 2) !== 0;
  const vertices = r.points(11);
  const miters = r.points(13);
  // Group 74 starts the parameters of one element at one vertex; the first 41 after it is the offset along the miter.
  const offsets: number[] = [];
  r.codes.forEach((code, i) => {
    if (code === 74) offsets.push(r.numberAt(i) > 0 ? r.number(41, undefined, i) : Number.NaN);
  });
  if (miters.length !== vertices.length || offsets.length !== vertices.length * elements) throw new BadRecord('mline is inconsistent');
  const stretches: Stretch[] = [];
  for (let e = 0; e < elements; e += 1) {
    const points = vertices.map((v, i): Vec3 => {
      const m = miters[i] ?? [0, 0, 0];
      const offset = offsets[i * elements + e] ?? Number.NaN;
      if (Number.isNaN(offset)) throw new BadRecord('mline is inconsistent');
      return [v[0] + m[0] * offset, v[1] + m[1] * offset, v[2] + m[2] * offset];
    });
    stretches.push(...outline(points, [], closed, objectAxes(Z_UP)));
  }
  return shape(common, stretches);
};

const insert: Parser = (r, common, note) => {
  const extrusion = extrusionOf(r);
  if (Math.abs(extrusion[2]) < 0.99 * Math.hypot(...extrusion)) note('tilted');
  const axes = objectAxes(extrusion);
  const rotation = radians(r.number(50, 0));
  const [c, s] = [Math.cos(rotation), Math.sin(rotation)];
  const turn: Matrix = [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
  const [sx, sy, sz] = [r.number(41, 1), r.number(42, 1), r.number(43, 1)];
  const scale: Matrix = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0];
  const frame = multiply(axes, turn);
  return {
    ...common,
    kind: 'insert',
    block: r.name(2),
    matrix: multiply(translation(applyPoint(axes, r.point(10))), multiply(frame, scale)),
    columns: Math.max(1, Math.trunc(r.number(70, 1))),
    rows: Math.max(1, Math.trunc(r.number(71, 1))),
    columnStep: applyPoint(frame, [r.number(44, 0), 0, 0]),
    rowStep: applyPoint(frame, [0, r.number(45, 0), 0]),
  };
};

/** Entities that can be read from one record. POLYLINE needs its VERTEX records and is handled by the reader. */
export const PARSERS: Readonly<Record<string, Parser>> = {
  LINE: (r, common) => shape(common, [line(r.point(10), r.point(11))]),

  LWPOLYLINE: (r, common) => {
    const z = r.number(38, 0);
    const [points, bulges]: [[number, number, number][], number[]] = [[], []];
    r.codes.forEach((code, i) => {
      if (code === 10) {
        points.push([r.numberAt(i), Number.NaN, z]);
        bulges.push(0);
      }
      const p = points.at(-1);
      if (p && code === 20) p[1] = r.numberAt(i);
      if (p && code === 42) bulges[bulges.length - 1] = r.numberAt(i);
    });
    if (points.some((p) => Number.isNaN(p[1]))) throw new BadRecord('group 20 is missing');
    return shape(common, outline(points, bulges, (r.number(70, 0) & 1) !== 0, objectAxes(extrusionOf(r))));
  },

  ARC: (r, common) => {
    const from = radians(r.number(50));
    return shape(common, [arc(objectAxes(extrusionOf(r)), r.point(10), r.number(40), from, endAfter(from, radians(r.number(51))))]);
  },

  CIRCLE: (r, common) => shape(common, [arc(objectAxes(extrusionOf(r)), r.point(10), r.number(40), 0, TURN)]),

  ELLIPSE: (r, common) => {
    const major = r.point(11);
    const ratio = r.number(40);
    const n = extrusionOf(r);
    const length = Math.hypot(...n) || 1;
    const minor: Vec3 = [
      ((n[1] * major[2] - n[2] * major[1]) * ratio) / length,
      ((n[2] * major[0] - n[0] * major[2]) * ratio) / length,
      ((n[0] * major[1] - n[1] * major[0]) * ratio) / length,
    ];
    const from = r.number(41, 0);
    return shape(common, [ellipse(r.point(10), major, minor, from, endAfter(from, r.number(42, TURN)))]);
  },

  SPLINE: (r, common, note) => {
    const control = r.points(10);
    if (control.length > 0) {
      return shape(common, outline(splinePoints(r.number(71), r.numbers(40), control, r.numbers(41)), [], false, objectAxes(Z_UP)));
    }
    // The curve between fit points is not stored, only where it passes.
    note('approximated');
    return shape(common, outline(r.points(11), [], (r.number(70, 0) & 1) !== 0, objectAxes(Z_UP)));
  },

  LEADER: (r, common) => shape(common, outline(r.points(10), [], false, objectAxes(Z_UP))),

  // The third and fourth corners of a SOLID are stored crosswise.
  SOLID: (r, common) => {
    const last = r.point(12);
    return shape(
      common, outline([r.point(10), r.point(11), r.point(13, last), last], [], true, objectAxes(extrusionOf(r))), { solid: true, pattern: 'SOLID' },
    );
  },
  '3DFACE': (r, common) => {
    const last = r.point(12);
    return shape(common, outline([r.point(10), r.point(11), last, r.point(13, last)], [], true, objectAxes(Z_UP)));
  },

  HATCH: hatch,
  MLINE: mline,
  TEXT: text,
  ATTRIB: text,
  ATTDEF: text,

  MTEXT: (r, common) => {
    const height = r.number(40);
    const n = extrusionOf(r);
    const angle = radians(r.number(50, 0));
    const direction = r.codes.lastIndexOf(11) > r.codes.lastIndexOf(50)
      ? r.point(11)
      : applyPoint(objectAxes(n), [Math.cos(angle), Math.sin(angle), 0]);
    const length = Math.hypot(...direction) || 1;
    const along: Vec3 = [(direction[0] / length) * height, (direction[1] / length) * height, (direction[2] / length) * height];
    const size = Math.hypot(...n) || 1;
    const up: Vec3 = [
      (n[1] * along[2] - n[2] * along[1]) / size, (n[2] * along[0] - n[0] * along[2]) / size, (n[0] * along[1] - n[1] * along[0]) / size,
    ];
    return { ...common, kind: 'text', text: plainMText(joined(r, 3, 1)), at: r.point(10), along, up };
  },

  INSERT: insert,

  // A dimension stores its picture in a block of its own, already in place.
  DIMENSION: (r, common) => (r.codes.includes(2)
    ? {
      ...common, kind: 'insert', block: r.name(2), matrix: translation([0, 0, 0]), columns: 1, rows: 1, columnStep: [0, 0, 0], rowStep: [0, 0, 0],
    }
    : null),
};

/** Drawing aids without an outline of their own. Counted, but no loss for a floor plan. */
export const IGNORED: ReadonlySet<string> = new Set(['POINT', 'VIEWPORT', 'RAY', 'XLINE', 'WIPEOUT']);

const VERTEX_FRAME = 16;

/** Outline of a POLYLINE from its own record and its vertices. Null for meshes. */
export const polyline = (header: { flags: number; elevation: number; extrusion: Vec3 }, vertices: readonly { at: Vec3; bulge: number; flags: number }[], common: Common): Parsed => {
  if ((header.flags & (16 | 64)) !== 0) return null;
  const spatial = (header.flags & 8) !== 0;
  // A smoothed polyline also lists the points it was made from.
  const drawn = vertices.filter((v) => (v.flags & VERTEX_FRAME) === 0);
  const points = drawn.map(({ at }): Vec3 => (spatial ? at : [at[0], at[1], header.elevation]));
  const axes = objectAxes(spatial ? Z_UP : header.extrusion);
  return shape(common, outline(points, drawn.map((v) => v.bulge), (header.flags & 1) !== 0, axes));
};
