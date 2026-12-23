import { nameKey } from './drawing.ts';
import type { CadDrawing, Entity, InsertEntity, Stretch } from './drawing.ts';
import { CadError, IssueLog } from './issues.ts';
import type { Issue } from './issues.ts';
import { IDENTITY, applyPoint, multiply, translation } from './matrix.ts';
import type { Matrix, Vec3 } from './matrix.ts';

/** One placement of a block. An array insert gives one placement per cell. */
export interface Placement {
  readonly entity: InsertEntity;
  /** Index of the placement this one is nested in, or -1. */
  readonly parent: number;
  /** Effective layer: layer 0 inside a block takes the layer of the insert. */
  readonly layer: number;
  /** Maps block coordinates, base point included, to the drawing. */
  readonly matrix: Matrix;
  readonly column: number;
  readonly row: number;
}

export interface PlacedText {
  readonly text: string;
  readonly tag?: string;
  readonly handle: string;
  readonly placement: number;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly height: number;
  /** Reading direction, counterclockwise from +x, in radians. */
  readonly rotation: number;
  readonly mirrored: boolean;
}

/**
 * Everything visible in model space, seen from above, in drawing units.
 * Shapes are kept in typed arrays because a real plan has several hundred thousand.
 */
export interface FlatDrawing {
  readonly placements: readonly Placement[];
  readonly texts: readonly PlacedText[];
  readonly shapeCount: number;
  /** Source entity of each shape. */
  readonly entities: readonly Entity[];
  readonly shapeEntity: Uint32Array;
  readonly shapePlacement: Int32Array;
  readonly shapeLayer: Uint32Array;
  /** Stretches of shape i are `shapeStart[i]` up to `shapeStart[i + 1]`. */
  readonly shapeStart: Uint32Array;
  /**
   * Numbers of stretch j are `stretchStart[j]` up to `stretchStart[j + 1]` in `data`.
   * Four numbers are a line x1 y1 x2 y2; eight are an arc cx cy ux uy vx vy t0 t1 (see `Stretch`).
   */
  readonly stretchStart: Uint32Array;
  readonly data: Float64Array;
  /** Objects left out because they or their layer are switched off or frozen, by layer index. */
  readonly hidden: ReadonlyMap<number, number>;
  readonly maxDepth: number;
  readonly issues: readonly Issue[];
}

export interface FlattenOptions {
  /** Also returns objects on frozen and switched-off layers. */
  readonly includeHidden?: boolean;
  /** Stops files that expand without end. */
  readonly maxObjects?: number;
}

const MAX_DEPTH = 64;
const MAX_OBJECTS = 5_000_000;

type Numbers = Float64Array | Uint32Array | Int32Array;

/** Typed array that doubles when it is full. */
class Growing<T extends Numbers> {
  #array: T;
  readonly #make: (length: number) => T;
  length = 0;

  constructor(make: (length: number) => T) {
    this.#make = make;
    this.#array = make(1024);
  }

  push(value: number): void {
    if (this.length === this.#array.length) {
      const next = this.#make(this.#array.length * 2);
      next.set(this.#array);
      this.#array = next;
    }
    this.#array[this.length] = value;
    this.length += 1;
  }

  done(): T {
    return this.#array.slice(0, this.length) as T;
  }
}

/** Expands every block placement of model space and drops the height coordinate. */
export const flatten = (drawing: CadDrawing, options: FlattenOptions = {}): FlatDrawing => {
  const limit = options.maxObjects ?? MAX_OBJECTS;
  const issues = new IssueLog();
  const placements: Placement[] = [];
  const texts: PlacedText[] = [];
  const entities: Entity[] = [];
  const entityIndex = new Map<Entity, number>();
  const shapeEntity = new Growing((n) => new Uint32Array(n));
  const shapePlacement = new Growing((n) => new Int32Array(n));
  const shapeLayer = new Growing((n) => new Uint32Array(n));
  const shapeStart = new Growing((n) => new Uint32Array(n));
  const stretchStart = new Growing((n) => new Uint32Array(n));
  const data = new Growing((n) => new Float64Array(n));
  const hidden = new Map<number, number>();
  const open = new Set<string>();
  let maxDepth = 0;

  const addStretch = (m: Matrix, s: Stretch): void => {
    stretchStart.push(data.length);
    const at = (i: number) => s[i] ?? 0;
    const point = (i: number) => {
      data.push(m[0] * at(i) + m[1] * at(i + 1) + m[2] * at(i + 2) + m[3]);
      data.push(m[4] * at(i) + m[5] * at(i + 1) + m[6] * at(i + 2) + m[7]);
    };
    const direction = (i: number) => {
      data.push(m[0] * at(i) + m[1] * at(i + 1) + m[2] * at(i + 2));
      data.push(m[4] * at(i) + m[5] * at(i + 1) + m[6] * at(i + 2));
    };
    point(0);
    if (s.length === 6) {
      point(3);
      return;
    }
    direction(3);
    direction(6);
    data.push(at(9));
    data.push(at(10));
  };

  const place = (entity: Entity, m: Matrix, placement: number, layer: number): void => {
    if (shapeEntity.length + texts.length + placements.length >= limit) throw new CadError('too-large', `more than ${String(limit)} objects`);
    if (entity.kind === 'shape') {
      let index = entityIndex.get(entity);
      if (index === undefined) entityIndex.set(entity, index = entities.push(entity) - 1);
      shapeEntity.push(index);
      shapePlacement.push(placement);
      shapeLayer.push(layer);
      shapeStart.push(stretchStart.length);
      for (const s of entity.stretches) addStretch(m, s);
    } else if (entity.kind === 'text') {
      const direction = ([x, y, z]: Vec3) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z] as const;
      const [x, y] = applyPoint(m, entity.at);
      const [ax, ay] = direction(entity.along);
      const [ux, uy] = direction(entity.up);
      texts.push({
        text: entity.text, ...(entity.tag === undefined ? {} : { tag: entity.tag }), handle: entity.handle, placement, layer, x, y,
        // Height square to the reading direction; the two differ when a block is stretched unevenly.
        height: Math.abs(ax * uy - ay * ux) / (Math.hypot(ax, ay) || 1), rotation: Math.atan2(ay, ax), mirrored: ax * uy - ay * ux < 0,
      });
    }
  };

  /**
   * `inherited` is the layer that layer 0 stands for. Freezing the layer of an insert hides all of its
   * content; switching that layer off hides only what is drawn on the layer itself.
   */
  const walk = (list: readonly Entity[], m: Matrix, parent: number, inherited: number | null, depth: number): void => {
    maxDepth = Math.max(maxDepth, depth);
    for (const entity of list) {
      const own = drawing.layers[entity.layer];
      const index = inherited !== null && own?.name === '0' ? inherited : entity.layer;
      const layer = drawing.layers[index];
      const gone = options.includeHidden !== true && (entity.hidden || layer?.frozen === true);
      if (gone || (options.includeHidden !== true && layer?.off === true && entity.kind !== 'insert')) {
        hidden.set(index, (hidden.get(index) ?? 0) + 1);
      } else if (entity.kind === 'insert') {
        expand(entity, m, parent, index, depth);
      } else {
        place(entity, m, parent, index);
      }
    }
  };

  const expand = (entity: InsertEntity, m: Matrix, parent: number, layer: number, depth: number): void => {
    const key = nameKey(entity.block);
    const block = drawing.blocks.get(key);
    if (!block) {
      issues.add('missing-block', entity.block, entity.handle);
    } else if (open.has(key)) {
      issues.add('cyclic-block', entity.block, entity.handle);
    } else if (depth >= MAX_DEPTH) {
      issues.add('too-deep', entity.block, entity.handle);
    } else {
      if (entity.columns * entity.rows > limit) throw new CadError('too-large', `array of ${String(entity.columns * entity.rows)} blocks`);
      open.add(key);
      const toBase = multiply(entity.matrix, translation([-block.base[0], -block.base[1], -block.base[2]]));
      for (let row = 0; row < entity.rows; row += 1) {
        for (let column = 0; column < entity.columns; column += 1) {
          const step = (i: 0 | 1 | 2) => entity.columnStep[i] * column + entity.rowStep[i] * row;
          const matrix = multiply(m, multiply(translation([step(0), step(1), step(2)]), toBase));
          if (shapeEntity.length + texts.length + placements.length >= limit) throw new CadError('too-large', `more than ${String(limit)} objects`);
          const index = placements.push({ entity, parent, layer, matrix, column, row }) - 1;
          walk(block.entities, matrix, index, layer, depth + 1);
        }
      }
      open.delete(key);
    }
  };

  walk(drawing.modelSpace, IDENTITY, -1, null, 0);
  shapeStart.push(stretchStart.length);
  stretchStart.push(data.length);
  return {
    placements,
    texts,
    shapeCount: shapeEntity.length,
    entities,
    shapeEntity: shapeEntity.done(),
    shapePlacement: shapePlacement.done(),
    shapeLayer: shapeLayer.done(),
    shapeStart: shapeStart.done(),
    stretchStart: stretchStart.done(),
    data: data.done(),
    hidden,
    maxDepth,
    issues: issues.list(),
  };
};

/** Handles from the outermost insert down to the object: the lasting address of an object in its source file. */
export const sourcePath = (flat: FlatDrawing, placement: number, handle: string): string[] => {
  const path = [handle];
  for (let p = flat.placements[placement]; p; p = flat.placements[p.parent]) path.push(p.entity.handle);
  return path.reverse();
};

/** Box around a stretch of `FlatDrawing.data` as [min x, min y, max x, max y]. */
export const stretchBounds = (data: ArrayLike<number>, start: number, end: number): [number, number, number, number] => {
  const at = (i: number) => data[start + i] ?? 0;
  if (end - start === 4) return [Math.min(at(0), at(2)), Math.min(at(1), at(3)), Math.max(at(0), at(2)), Math.max(at(1), at(3))];
  const [from, to] = [Math.min(at(6), at(7)), Math.max(at(6), at(7))];
  const range = (c: number, u: number, v: number): [number, number] => {
    const angles = [from, to];
    // The extremes of c + u cos t + v sin t repeat every half turn.
    const first = Math.atan2(v, u);
    for (let k = Math.ceil((from - first) / Math.PI); first + k * Math.PI < to && angles.length < 6; k += 1) angles.push(first + k * Math.PI);
    const values = angles.map((t) => c + u * Math.cos(t) + v * Math.sin(t));
    return [Math.min(...values), Math.max(...values)];
  };
  const [x0, x1] = range(at(0), at(2), at(4));
  const [y0, y1] = range(at(1), at(3), at(5));
  return [x0, y0, x1, y1];
};
