export type Vec3 = readonly [number, number, number];
/** Affine map as three rows of [x, y, z, translation]. */
export type Matrix = readonly [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export const translation = ([x, y, z]: Vec3): Matrix => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];

/** Map that applies `n` first and `m` second. */
export const multiply = (m: Matrix, n: Matrix): Matrix => {
  const cell = (r: number, c: number) => {
    const [a, b, d, t] = [m[r * 4], m[r * 4 + 1], m[r * 4 + 2], m[r * 4 + 3]] as [number, number, number, number];
    const [p, q, s] = [n[c], n[4 + c], n[8 + c]] as [number, number, number];
    return a * p + b * q + d * s + (c === 3 ? t : 0);
  };
  return [
    cell(0, 0), cell(0, 1), cell(0, 2), cell(0, 3),
    cell(1, 0), cell(1, 1), cell(1, 2), cell(1, 3),
    cell(2, 0), cell(2, 1), cell(2, 2), cell(2, 3),
  ];
};

export const applyPoint = (m: Matrix, [x, y, z]: Vec3): Vec3 => [
  m[0] * x + m[1] * y + m[2] * z + m[3],
  m[4] * x + m[5] * y + m[6] * z + m[7],
  m[8] * x + m[9] * y + m[10] * z + m[11],
];

export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const n = Math.hypot(...a);
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Axes of the object coordinate system of an extrusion direction (the DXF "arbitrary axis algorithm"). */
export const objectAxes = (extrusion: Vec3): Matrix => {
  if (Math.hypot(...extrusion) === 0) return IDENTITY;
  const n = unit(extrusion);
  const x = unit(cross(Math.abs(n[0]) < 1 / 64 && Math.abs(n[1]) < 1 / 64 ? [0, 1, 0] : [0, 0, 1], n));
  const y = cross(n, x);
  return [x[0], y[0], n[0], 0, x[1], y[1], n[1], 0, x[2], y[2], n[2], 0];
};
