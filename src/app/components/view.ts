import type { Point } from '../../core/geometry.ts';
import { ISOMETRIC_DEG, wholeSpan } from '../../scene/camera.ts';
import type { Camera } from '../../scene/camera.ts';
import type { Bounds } from '../../scene/plan-paths.ts';

/** Part of the plan that is shown, from above and from the side alike. Zoom 1 shows all of it, and without a centre its middle. */
export interface View {
  readonly zoom: number;
  readonly centre: Point | null;
}
export const WHOLE: View = { zoom: 1, centre: null };
export const MAX_ZOOM = 64;

/** How one looks at the building from the side. */
export interface Stand {
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly parallel: boolean;
  /** Height at which walls are cut. */
  readonly cutM: number;
}
export const ISOMETRIC: Stand = { azimuthDeg: 45, elevationDeg: ISOMETRIC_DEG, parallel: true, cutM: 2.1 };

export const cameraOf = ({ zoom, centre }: View, { azimuthDeg, elevationDeg, parallel }: Stand, bounds: Bounds, aspect: number): Camera => ({
  azimuthDeg, elevationDeg, parallel,
  target: centre ?? [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2],
  spanM: wholeSpan(bounds, aspect, elevationDeg, parallel) / zoom,
});
