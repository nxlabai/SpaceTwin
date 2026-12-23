import type { Point } from '../core/geometry.ts';
import type { Bounds } from './plan-paths.ts';

/** Metres: x to the right on the plan, y up on the plan, z above the floor. */
export type Place = readonly [x: number, y: number, z: number];

/** View of the building from the side. The target lies on the floor and is in the middle of the picture. */
export interface Camera {
  readonly target: Point;
  /** Metres that fit into the height of the picture at the target. */
  readonly spanM: number;
  /** Direction the camera looks in: 0 is up on the plan, 90 to its right. */
  readonly azimuthDeg: number;
  /** 90 looks straight down, 0 along the floor. */
  readonly elevationDeg: number;
  /** Parallel edges stay parallel, as in isometric drawings. Otherwise near things are larger. */
  readonly parallel: boolean;
}

/** Tilt at which the three directions of a room are shortened alike. */
export const ISOMETRIC_DEG = (Math.asin(1 / Math.sqrt(3)) * 180) / Math.PI;
/** Lower than this, the walls in front hide everything. */
export const LOWEST_DEG = 15;
export const HIGHEST_DEG = 90;
/** Half of the field of view, as a tangent: 32 degrees from top to bottom, which hardly distorts. */
const TAN = Math.tan((16 * Math.PI) / 180);
/** Highest thing in a picture. The target lies on the floor, so there has to be room for it above the middle. */
const TALL_M = 2.7;
const MARGIN = 1.03;

const dot = (a: Place, b: Place): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const axesOf = ({ azimuthDeg, elevationDeg }: Camera): { readonly right: Place; readonly up: Place; readonly forward: Place } => {
  const [a, e] = [(azimuthDeg * Math.PI) / 180, (elevationDeg * Math.PI) / 180];
  const [sa, ca, se, ce] = [Math.sin(a), Math.cos(a), Math.sin(e), Math.cos(e)];
  return { right: [ca, -sa, 0], up: [sa * se, ca * se, ce], forward: [sa * ce, ca * ce, -se] };
};
const distanceOf = (camera: Camera): number => camera.spanM / 2 / TAN;
const eyeOf = (camera: Camera): Place => {
  const { forward } = axesOf(camera);
  const far = distanceOf(camera);
  return [camera.target[0] - forward[0] * far, camera.target[1] - forward[1] * far, -forward[2] * far];
};

/** Where the light that reaches the picture comes to: a place, or for a parallel view a direction. */
export const viewer = (camera: Camera): { readonly place: Place; readonly direction: false } | { readonly place: Place; readonly direction: true } => {
  const { forward } = axesOf(camera);
  return camera.parallel ? { place: [-forward[0], -forward[1], -forward[2]], direction: true } : { place: eyeOf(camera), direction: false };
};

/** Matrix from plan coordinates to clip space, row by row. `reachM` is how far things may lie from the target. */
export const cameraMatrix = (camera: Camera, aspect: number, reachM: number): number[] => {
  const { right, up, forward } = axesOf(camera);
  const target: Place = [camera.target[0], camera.target[1], 0];
  const row = (axis: Place, scale: number, from: Place): [number, number, number, number] => [axis[0] * scale, axis[1] * scale, axis[2] * scale, -dot(axis, from) * scale];
  if (camera.parallel) {
    const scale = 2 / camera.spanM;
    return [...row(right, scale / aspect, target), ...row(up, scale, target), ...row(forward, 1 / reachM, target), 0, 0, 0, 1];
  }
  const eye = eyeOf(camera);
  const distance = distanceOf(camera);
  const [near, far] = [distance * 0.05, distance + 2 * reachM];
  const depth = row(forward, (far + near) / (far - near), eye);
  return [...row(right, 1 / (TAN * aspect), eye), ...row(up, 1 / TAN, eye), depth[0], depth[1], depth[2], depth[3] - (2 * far * near) / (far - near), ...row(forward, 1, eye)];
};

export interface Seen {
  /** Pixels from the left upper corner. */
  readonly x: number;
  readonly y: number;
  readonly pxPerM: number;
}
/** Where places appear in a picture of the given size. Null for what lies behind the camera. */
export const projector = (camera: Camera, width: number, height: number): ((place: Place) => Seen | null) => {
  const { right, up, forward } = axesOf(camera);
  const target: Place = [camera.target[0], camera.target[1], 0];
  const distance = distanceOf(camera);
  const scale = height / camera.spanM;
  return (place) => {
    const from: Place = [place[0] - target[0], place[1] - target[1], place[2]];
    const depth = camera.parallel ? distance : distance + dot(from, forward);
    if (depth < distance * 0.05) return null;
    const pxPerM = (scale * distance) / depth;
    return { x: width / 2 + dot(from, right) * pxPerM, y: height / 2 - dot(from, up) * pxPerM, pxPerM };
  };
};

/** Place on the floor that appears at a pixel. Null above the horizon. */
export const floorAt = (camera: Camera, width: number, height: number, x: number, y: number): Point | null => {
  const { right, up, forward } = axesOf(camera);
  const scale = camera.spanM / height;
  const [across, upward] = [(x - width / 2) * scale, (height / 2 - y) * scale];
  const at = (i: 0 | 1 | 2) => right[i] * across + up[i] * upward;
  const far = distanceOf(camera);
  // From the eye through the pixel, or straight ahead from the pixel.
  const way: Place = camera.parallel ? forward : [forward[0] * far + at(0), forward[1] * far + at(1), forward[2] * far + at(2)];
  if (way[2] >= -1e-9) return null;
  const start: Place = camera.parallel ? [camera.target[0] + at(0), camera.target[1] + at(1), at(2)] : eyeOf(camera);
  const t = -start[2] / way[2];
  return [start[0] + way[0] * t, start[1] + way[1] * t];
};

/** Height of the picture in metres that shows a whole plan from any side, so that turning does not change the size. */
export const wholeSpan = ({ minX, minY, maxX, maxY }: Bounds, aspect: number, elevationDeg: number, parallel: boolean): number => {
  const across = Math.hypot(maxX - minX, maxY - minY);
  const tilt = (elevationDeg * Math.PI) / 180;
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
  if (parallel) return Math.max(across / aspect, across * sin + 2 * TALL_M * cos) * MARGIN;
  // What lies nearer than the target appears larger, by its distance along the view over that of the target.
  const near = TAN * cos;
  return (Math.max(across * Math.hypot(1 / aspect, near), across * (sin + near)) + 2 * TALL_M * Math.max(cos, TAN * sin)) * MARGIN;
};
