import type { Point } from '../../core/geometry.ts';
import type { CleanResult } from '../clean.ts';
import { nameKey } from '../drawing.ts';
import type { CadDrawing } from '../drawing.ts';
import type { FlatDrawing } from '../flatten.ts';
import { blockShapes, shortLayerName } from '../inventory.ts';
import type { Category, Profile } from '../profile/profile.ts';
import type { Leaf } from './openings.ts';
import { distance, segment } from './segments.ts';
import type { Segment } from './segments.ts';

/** Curves become chords that stay within this distance of them. */
const CHORD_M = 0.001;

/** Gives drawn objects a meaning and brings them into plan metres. */
export class Source {
  readonly drawing: CadDrawing;
  readonly flat: FlatDrawing;
  readonly profile: Profile;
  readonly metresPerUnit: number;
  /** Subtracted from drawing metres, so that numbers stay small. */
  origin: Point = [0, 0];
  /** Category of each shape; null when no rule applies, `ignore` for defects. */
  readonly shapes: readonly (Category | null)[];
  readonly placements: readonly (Category | null)[];
  readonly definition: (placement: number) => string;
  /** Category that the rules give each layer. */
  readonly layers: readonly (Category | null)[];

  constructor(drawing: CadDrawing, flat: FlatDrawing, cleaned: CleanResult, profile: Profile) {
    [this.drawing, this.flat, this.profile] = [drawing, flat, profile];
    this.metresPerUnit = drawing.metresPerUnit ?? 0.001;
    const rules = profile.layers.map((r) => ({ match: new RegExp(r.match, 'iu'), reference: new RegExp(r.reference ?? '', 'iu'), category: r.category }));
    this.layers = drawing.layers.map(({ name }) => {
      const short = shortLayerName(name);
      const prefix = name.slice(0, name.length - short.length);
      return rules.find((r) => r.match.test(short) && r.reference.test(prefix))?.category ?? null;
    });
    const decided = new Map(profile.blocks.map((b) => [b.definition, b.category]));
    const shapeOf = blockShapes(drawing);
    this.definition = (p) => `shape:${shapeOf(nameKey(flat.placements[p]?.entity.block ?? ''))}`;

    // Parents come before children. A decision about a block holds for everything in it.
    const fixed: (Category | undefined)[] = [];
    const placements: (Category | null)[] = [];
    flat.placements.forEach((p, i) => {
      const own = p.entity.type !== 'INSERT' ? 'ignore' : decided.size > 0 ? decided.get(this.definition(i)) : undefined;
      fixed.push(fixed[p.parent] ?? own);
      placements.push(fixed[i] ?? this.layers[p.layer] ?? placements[p.parent] ?? null);
    });
    this.placements = placements;
    const of = (layer: number, placement: number) => fixed[placement] ?? this.layers[layer] ?? placements[placement] ?? null;
    this.shapes = Array.from(flat.shapeLayer, (layer, i) => (cleaned.usable[i] === 1 ? of(layer, flat.shapePlacement[i] ?? -1) : 'ignore'));
    this.textCategory = (i) => {
      const t = flat.texts[i];
      return t ? of(t.layer, t.placement) : null;
    };
  }

  readonly textCategory: (text: number) => Category | null;

  point(x: number, y: number): Point {
    return [x * this.metresPerUnit - this.origin[0], y * this.metresPerUnit - this.origin[1]];
  }

  /** Corners of a shape in plan metres, one list for each drawn stretch. */
  stretches(shape: number): Point[][] {
    const { flat } = this;
    const lists: Point[][] = [];
    for (let j = flat.shapeStart[shape] ?? 0; j < (flat.shapeStart[shape + 1] ?? 0); j += 1) {
      const [start, end] = [flat.stretchStart[j] ?? 0, flat.stretchStart[j + 1] ?? 0];
      const at = (i: number) => flat.data[start + i] ?? 0;
      if (end - start === 4) {
        lists.push([this.point(at(0), at(1)), this.point(at(2), at(3))]);
        continue;
      }
      const radius = Math.max(Math.hypot(at(2), at(3)), Math.hypot(at(4), at(5))) * this.metresPerUnit;
      const step = Math.min(Math.PI / 4, 2 * Math.acos(Math.max(0, 1 - CHORD_M / Math.max(radius, CHORD_M))));
      const n = Math.max(1, Math.ceil(Math.abs(at(7) - at(6)) / step));
      lists.push(Array.from({ length: n + 1 }, (_, k): Point => {
        const t = at(6) + ((at(7) - at(6)) * k) / n;
        return this.point(at(0) + at(2) * Math.cos(t) + at(4) * Math.sin(t), at(1) + at(3) * Math.cos(t) + at(5) * Math.sin(t));
      }));
    }
    return lists;
  }

  indices(...categories: readonly Category[]): number[] {
    return [...this.shapes.keys()].filter((i) => {
      const c = this.shapes[i];
      return c !== null && c !== undefined && categories.includes(c);
    });
  }

  /** Drawn lines of some categories. Hatching is left out: it fills walls but does not bound them. */
  segments(...categories: readonly Category[]): Segment[] {
    return this.indices(...categories).filter((i) => this.entity(i)?.type !== 'HATCH').flatMap((i) => this.stretches(i).flatMap((list) => list.slice(1).flatMap((b, k): Segment[] => {
      const a = list[k];
      return a && distance(a, b) > 1e-6 ? [segment(a, b, i)] : [];
    })));
  }

  entity(shape: number) {
    return this.flat.entities[this.flat.shapeEntity[shape] ?? 0];
  }

  /** Arcs on door layers that look like the swing of a leaf. */
  leaves(): Leaf[] {
    const { flat } = this;
    return this.indices('door').flatMap((shape) => {
      const found: Leaf[] = [];
      for (let j = flat.shapeStart[shape] ?? 0; j < (flat.shapeStart[shape + 1] ?? 0); j += 1) {
        const [start, end] = [flat.stretchStart[j] ?? 0, flat.stretchStart[j + 1] ?? 0];
        if (end - start !== 8) continue;
        const at = (i: number) => flat.data[start + i] ?? 0;
        const [u, v] = [Math.hypot(at(2), at(3)), Math.hypot(at(4), at(5))];
        const [width, sweep] = [u * this.metresPerUnit, (Math.abs(at(7) - at(6)) * 180) / Math.PI];
        if (Math.abs(u - v) > 0.02 * u || width < 0.3 || width > 2 || sweep < 25 || sweep > 200) continue;
        const on = (t: number) => this.point(at(0) + at(2) * Math.cos(t) + at(4) * Math.sin(t), at(1) + at(3) * Math.cos(t) + at(5) * Math.sin(t));
        // A leaf that swings both ways is closed in the middle of its half circle.
        const ends = sweep > 150 ? [on((at(6) + at(7)) / 2)] : [on(at(6)), on(at(7))];
        found.push({ hinge: this.point(at(0), at(1)), ends, width, shape });
      }
      return found;
    });
  }
}
