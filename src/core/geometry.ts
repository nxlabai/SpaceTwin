export type Point = readonly [number, number];

/** Shoelace formula; positive for a counterclockwise outline. */
const signedAreaM2 = (points: readonly Point[]): number =>
  points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] ?? [x, y];
    return sum + x * ny - nx * y;
  }, 0) / 2;

/** Area of a simple outline; independent of orientation. */
export const polygonAreaM2 = (points: readonly Point[]): number => Math.abs(signedAreaM2(points));

/** Area of an outline without the holes inside it. */
export const areaWithHolesM2 = (outline: readonly Point[], holes: readonly (readonly Point[])[] = []): number =>
  polygonAreaM2(outline) - holes.reduce((sum, hole) => sum + polygonAreaM2(hole), 0);

export const perimeterM = (points: readonly Point[]): number =>
  points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] ?? [x, y];
    return sum + Math.hypot(nx - x, ny - y);
  }, 0);

/** Whether a point lies in a shape and in none of its holes. Asked for a great many points, so it makes no lists. */
export const contains = (region: Region, point: Point): boolean => {
  const x = point[0];
  const y = point[1];
  let inside = false;
  for (const ring of region) {
    let a = ring[0];
    if (!a) continue;
    for (let i = ring.length - 1; i >= 0; i -= 1) {
      // From the last corner to the first one, and so on back.
      const from = ring[i];
      if (!from) continue;
      if ((from[1] <= y) !== (a[1] <= y) && x < from[0] + ((a[0] - from[0]) * (y - from[1])) / (a[1] - from[1])) inside = !inside;
      a = from;
    }
  }
  return inside;
};

/** Middle of the longest free stretch halfway up, so that the label of an L-shaped room lies inside it. `widthM` is the length of that stretch. */
export const labelSpot = (rings: readonly (readonly Point[])[]): { readonly at: Point; readonly widthM: number } => {
  const ys = (rings[0] ?? []).map((p) => p[1]);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-4;
  const xs = rings.flatMap((ring) => ring.flatMap(([ax, ay], i): number[] => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    return (ay <= y) === (by <= y) ? [] : [ax + ((bx - ax) * (y - ay)) / (by - ay)];
  })).sort((a, b) => a - b);
  let best: readonly [number, number] = [xs[0] ?? 0, xs[1] ?? xs[0] ?? 0];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const [a, b] = [xs[i] ?? 0, xs[i + 1] ?? 0];
    if (b - a > best[1] - best[0]) best = [a, b];
  }
  return { at: [(best[0] + best[1]) / 2, y], widthM: best[1] - best[0] };
};

type Edge = readonly [x1: number, y1: number, x2: number, y2: number];
/** Region bounded by an outline and its holes, filled by the even-odd rule. */
export type Region = readonly (readonly Point[])[];

/** Edges that a horizontal line can cross, from low to high. */
const risingEdges = (region: Region): Edge[] => region.flatMap((ring) => ring.flatMap(([x, y], i): Edge[] => {
  const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
  if (y === ny) return [];
  return y < ny ? [[x, y, nx, ny]] : [[nx, ny, x, y]];
}));

/**
 * Area that two regions share. The plane is cut into horizontal strips at every corner and crossing.
 * Inside a strip no edges cross, so the shared width at half height times the strip height is exact.
 */
export const sharedAreaM2 = (a: Region, b: Region): number => {
  const [edgesA, edgesB] = [risingEdges(a), risingEdges(b)];
  const all = [...edgesA, ...edgesB];
  const levels = all.flatMap(([, y1, , y2]) => [y1, y2]);
  all.forEach(([x1, y1, x2, y2], i) => {
    for (const [x3, y3, x4, y4] of all.slice(i + 1)) {
      if (y3 >= y2 || y1 >= y4) continue;
      const [slope, other] = [(x2 - x1) / (y2 - y1), (x4 - x3) / (y4 - y3)];
      if (slope === other) continue;
      const y = (x3 - other * y3 - (x1 - slope * y1)) / (slope - other);
      if (y > Math.max(y1, y3) && y < Math.min(y2, y4)) levels.push(y);
    }
  });
  levels.sort((p, q) => p - q);

  const crossings = (edges: readonly Edge[], y: number): number[] => edges
    .filter(([, y1, , y2]) => y1 < y && y < y2)
    .map(([x1, y1, x2, y2]) => x1 + ((x2 - x1) * (y - y1)) / (y2 - y1))
    .sort((p, q) => p - q);
  let area = 0;
  levels.forEach((low, i) => {
    const high = levels[i + 1];
    if (high === undefined || high <= low) return;
    const [inA, inB] = [crossings(edgesA, (low + high) / 2), crossings(edgesB, (low + high) / 2)];
    for (let p = 0; p + 1 < inA.length; p += 2) {
      for (let q = 0; q + 1 < inB.length; q += 2) {
        const width = Math.min(inA[p + 1] ?? 0, inB[q + 1] ?? 0) - Math.max(inA[p] ?? 0, inB[q] ?? 0);
        if (width > 0) area += width * (high - low);
      }
    }
  });
  return area;
};
