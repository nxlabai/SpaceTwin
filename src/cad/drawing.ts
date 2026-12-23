import type { Issue } from './issues.ts';
import type { Matrix, Vec3 } from './matrix.ts';

/**
 * One drawn stretch, in the coordinates of the block that owns it.
 * - 6 numbers: line x1 y1 z1 x2 y2 z2
 * - 11 numbers: arc c u v t0 t1, the points c + u cos t + v sin t for t from t0 to t1.
 *   Circles, arcs and ellipses all have this form and keep it under any affine map, mirrored or stretched.
 * The end of one stretch and the start of the next differ only where a new outline begins.
 */
export type Stretch = readonly number[];

interface EntityBase {
  /** DXF entity type, such as LWPOLYLINE. */
  readonly type: string;
  readonly handle: string;
  /** Index into `CadDrawing.layers`. */
  readonly layer: number;
  readonly hidden: boolean;
}
export interface ShapeEntity extends EntityBase {
  readonly kind: 'shape';
  readonly stretches: readonly Stretch[];
  /** Set for hatches and solids: the outlines bound an area. */
  readonly fill?: { readonly solid: boolean; readonly pattern: string };
}
export interface TextEntity extends EntityBase {
  readonly kind: 'text';
  readonly text: string;
  readonly at: Vec3;
  /** Reading direction and up direction, both as long as the text is high. */
  readonly along: Vec3;
  readonly up: Vec3;
  /** Attribute name, for ATTRIB and ATTDEF. */
  readonly tag?: string;
}
export interface InsertEntity extends EntityBase {
  readonly kind: 'insert';
  /** Key into `CadDrawing.blocks`. */
  readonly block: string;
  /** Maps block coordinates, measured from the base point, to the owner. */
  readonly matrix: Matrix;
  readonly columns: number;
  readonly rows: number;
  readonly columnStep: Vec3;
  readonly rowStep: Vec3;
}
export type Entity = ShapeEntity | TextEntity | InsertEntity;

export interface CadLayer {
  readonly name: string;
  readonly frozen: boolean;
  readonly off: boolean;
  /** False when entities use the layer but the layer table does not list it. */
  readonly defined: boolean;
}

export interface CadBlock {
  readonly name: string;
  readonly base: Vec3;
  readonly entities: readonly Entity[];
}

/** A drawing as stored: blocks are not expanded and coordinates are drawing units. */
export interface CadDrawing {
  readonly version: string | null;
  readonly encoding: string;
  /** Null when the file does not say; the user must then choose. */
  readonly metresPerUnit: number | null;
  readonly layers: readonly CadLayer[];
  readonly blocks: ReadonlyMap<string, CadBlock>;
  readonly modelSpace: readonly Entity[];
  /** Entities of the active sheet, which is not part of the plan. */
  readonly paperSpaceCount: number;
  /** Records in the BLOCKS and ENTITIES sections by type, read or not. */
  readonly recordCounts: ReadonlyMap<string, number>;
  readonly issues: readonly Issue[];
}

/** Block and layer names are not case-sensitive. */
export const nameKey = (name: string): string => name.toUpperCase();
