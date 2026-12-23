import { contains, perimeterM, polygonAreaM2 } from '../../core/geometry.ts';
import type { Point, Region } from '../../core/geometry.ts';
import { boxOf, distance, grow, nearestOn, segment, tidy } from '../recognize/segments.ts';

/** Corners closer than this are the same corner. Half of what two outlines traced from one line may differ by. */
const SNAP_M = 0.0005;
/** Anything narrower is left over from lines that nearly coincide. */
const SLIVER_M = 0.005;

export interface Piece {
  readonly outline: readonly Point[];
  readonly holes: readonly (readonly Point[])[];
}
/** Stretch of a cut with a piece on each side, given by index. */
export interface Seam {
  readonly line: readonly Point[];
  readonly left: number;
  readonly right: number;
}
export interface Overlay {
  /** Largest first. */
  readonly pieces: readonly Piece[];
  readonly seams: readonly Seam[];
}

export const ringsOf = (piece: Piece): Region => [piece.outline, ...piece.holes];
const signed = (ring: readonly Point[]): number => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
  return sum + x * ny - nx * y;
}, 0) / 2;

/** Mean width of a shape: that of a long strip with the same area and outline. */
export const widthOf = (region: Region): number => {
  const [outline = [], ...holes] = region;
  const area = polygonAreaM2(outline) - holes.reduce((sum, h) => sum + polygonAreaM2(h), 0);
  return (2 * area) / (perimeterM(outline) + holes.reduce((sum, h) => sum + perimeterM(h), 0));
};

/** Gives nearby points one number. */
class Corners {
  readonly points: Point[] = [];
  readonly #cells = new Map<string, number[]>();

  id(p: Point): number {
    const [cx, cy] = [Math.floor(p[0] / SNAP_M), Math.floor(p[1] / SNAP_M)];
    for (let y = cy - 1; y <= cy + 1; y += 1) {
      for (let x = cx - 1; x <= cx + 1; x += 1) {
        for (const i of this.#cells.get(`${String(x)},${String(y)}`) ?? []) if (distance(this.points[i] ?? [Infinity, 0], p) <= SNAP_M) return i;
      }
    }
    const key = `${String(cx)},${String(cy)}`;
    this.#cells.set(key, [...this.#cells.get(key) ?? [], this.points.length]);
    return this.points.push(p) - 1;
  }

  at(i: number): Point {
    return this.points[i] ?? [0, 0];
  }
}

interface Edge {
  readonly a: number;
  readonly b: number;
  /** Regions this edge bounds. A line drawn twice in one region bounds nothing. */
  readonly regions: Set<number>;
  /** Place along the cuts, or -1. */
  cut: number;
  /** Corner where the cut enters this edge. */
  start: number;
}
interface Half {
  readonly from: number;
  readonly to: number;
  readonly edge: Edge;
  loop: number;
}

const ringEdges = (region: Region): (readonly [Point, Point])[] => region.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length] ?? p] as const));

/** Cuts all lines where they meet, so that afterwards they touch at their ends only. */
const arrange = (regions: readonly Region[], cuts: readonly (readonly [Point, Point])[]) => {
  const corners = new Corners();
  const lines = [...regions.flatMap((r, region) => ringEdges(r).map(([a, b]) => ({ a, b, region }))), ...cuts.map(([a, b]) => ({ a, b, region: -1 }))].map(({ a, b, region }) => {
    const [i, k] = [corners.id(a), corners.id(b)];
    return { a: corners.at(i), b: corners.at(k), region, box: grow(boxOf([corners.at(i), corners.at(k)]), SNAP_M) };
  });
  lines.forEach((l, i) => {
    for (const o of lines.slice(i + 1)) {
      if (l.box[0] > o.box[2] || o.box[0] > l.box[2] || l.box[1] > o.box[3] || o.box[1] > l.box[3]) continue;
      const [ux, uy, vx, vy] = [l.b[0] - l.a[0], l.b[1] - l.a[1], o.b[0] - o.a[0], o.b[1] - o.a[1]];
      const cross = ux * vy - uy * vx;
      // Lines that nearly overlap meet at their ends, which are corners already.
      if (Math.abs(cross) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) continue;
      const [t, s] = [((o.a[0] - l.a[0]) * vy - (o.a[1] - l.a[1]) * vx) / cross, ((o.a[0] - l.a[0]) * uy - (o.a[1] - l.a[1]) * ux) / cross];
      if (t > 0 && t < 1 && s > 0 && s < 1) corners.id([l.a[0] + t * ux, l.a[1] + t * uy]);
    }
  });
  const edges = new Map<string, Edge>();
  let order = 0;
  for (const l of lines) {
    const line = segment(l.a, l.b);
    const on: { readonly id: number; readonly along: number }[] = [];
    corners.points.forEach((p, id) => {
      if (p[0] < l.box[0] || p[0] > l.box[2] || p[1] < l.box[1] || p[1] > l.box[3]) return;
      const foot = nearestOn(line, p);
      if (distance(foot, p) <= SNAP_M) on.push({ id, along: distance(foot, l.a) });
    });
    on.sort((p, q) => p.along - q.along);
    for (let i = 0; i + 1 < on.length; i += 1) {
      const [a, b] = [on[i]?.id ?? 0, on[i + 1]?.id ?? 0];
      if (a === b) continue;
      const key = a < b ? `${String(a)},${String(b)}` : `${String(b)},${String(a)}`;
      const edge = edges.get(key) ?? { a, b, regions: new Set<number>(), cut: -1, start: a };
      edges.set(key, edge);
      if (l.region < 0) {
        if (edge.cut >= 0) continue;
        order += 1;
        [edge.cut, edge.start] = [order, a];
      } else if (!edge.regions.delete(l.region)) {
        edge.regions.add(l.region);
      }
    }
  }
  return { corners, edges: [...edges.values()] };
};

/** For each region: whether the left and the right side of an edge lie in it. */
const sidesOf = (edge: Edge, edges: readonly Edge[], corners: Corners, count: number): readonly [boolean[], boolean[]] => {
  const [a, b] = [corners.at(edge.a), corners.at(edge.b)];
  // A ray across the edge. Which regions it leaves on its way out tells where it started.
  const flat = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
  const [u, v] = flat ? [0, 1] as const : [1, 0] as const;
  const [mu, mv] = [(a[u] + b[u]) / 2, (a[v] + b[v]) / 2];
  const beyond = Array.from({ length: count }, () => false);
  for (const o of edges) {
    if (o === edge || o.regions.size === 0) continue;
    const [p, q] = [corners.at(o.a), corners.at(o.b)];
    if ((p[u] <= mu) === (q[u] <= mu) || p[v] + ((q[v] - p[v]) * (mu - p[u])) / (q[u] - p[u]) <= mv) continue;
    for (const r of o.regions) beyond[r] = !(beyond[r] ?? false);
  }
  const before = beyond.map((inside, r) => inside !== edge.regions.has(r));
  // Seen along the edge, the ray goes to the left when the edge runs in +x, or in -y.
  const left = flat ? b[0] > a[0] : b[1] < a[1];
  return left ? [beyond, before] : [before, beyond];
};

/** Follows the edges around every face, the face on the left. */
const loopsOf = (halves: readonly Half[], corners: Corners): Half[][] => {
  const from = new Map<number, Half[]>();
  for (const h of halves) {
    h.loop = -1;
    from.set(h.from, [...from.get(h.from) ?? [], h]);
  }
  const angle = (i: number, k: number) => Math.atan2(corners.at(k)[1] - corners.at(i)[1], corners.at(k)[0] - corners.at(i)[0]);
  const loops: Half[][] = [];
  for (const first of halves) {
    if (first.loop >= 0) continue;
    const loop: Half[] = [];
    let at: Half | undefined = first;
    while (at && at.loop < 0) {
      at.loop = loops.length;
      loop.push(at);
      const back = angle(at.to, at.from);
      let [next, least]: [Half | undefined, number] = [undefined, Infinity];
      for (const h of from.get(at.to) ?? []) {
        // The first edge clockwise from where we came. Going back is the last choice.
        const turn: number = h.to === at.from ? 2 * Math.PI : (back - angle(h.from, h.to) + 4 * Math.PI) % (2 * Math.PI);
        if (turn < least) [next, least] = [h, turn];
      }
      at = next;
    }
    loops.push(loop);
  }
  return loops;
};

/**
 * Combines regions, each filled by the even-odd rule, and divides the result along cuts. `keep` tells from the
 * regions a place lies in whether it belongs to the result. A cut that ends in the open divides nothing and is dropped.
 */
export const overlay = (regions: readonly Region[], keep: (inside: readonly boolean[]) => boolean, cuts: readonly (readonly [Point, Point])[] = []): Overlay => {
  const { corners, edges } = arrange(regions, cuts);
  let halves = edges.flatMap((edge): Half[] => {
    const [left, right] = sidesOf(edge, edges, corners, regions.length).map(keep);
    const there: Half = { from: edge.a, to: edge.b, edge, loop: -1 };
    const back: Half = { from: edge.b, to: edge.a, edge, loop: -1 };
    if (left && right) return edge.cut < 0 ? [] : [there, back];
    return left ? [there] : right ? [back] : [];
  });
  let loops = loopsOf(halves, corners);
  // A cut with the same face on both sides does not divide it.
  const useless = new Set<Edge>();
  const seen = new Map<Edge, number>();
  for (const h of halves) {
    if (seen.get(h.edge) === h.loop) useless.add(h.edge);
    seen.set(h.edge, h.loop);
  }
  if (useless.size > 0) {
    halves = halves.filter((h) => !useless.has(h.edge));
    loops = loopsOf(halves, corners);
  }

  const rings = loops.map((loop) => loop.map((h) => corners.at(h.from)));
  const areas = rings.map(signed);
  const outer = areas.flatMap((area, i) => (area > 0 && widthOf([rings[i] ?? []]) > SLIVER_M ? [i] : [])).sort((p, q) => (areas[q] ?? 0) - (areas[p] ?? 0));
  const holes = new Map<number, (readonly Point[])[]>();
  /** Piece that each loop bounds. */
  const pieceOf = new Map(outer.map((loop, piece) => [loop, piece]));
  areas.forEach((area, i) => {
    const ring = rings[i] ?? [];
    if (area >= 0 || ring.length < 3) return;
    const [a, b]: [Point, Point] = [ring[0] ?? [0, 0], ring[1] ?? [0, 0]];
    const length = distance(a, b) || 1;
    // The face lies on the left of its loops, also of those around its holes.
    const inside: Point = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / length) * SNAP_M * 0.1, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / length) * SNAP_M * 0.1];
    const owner = outer.filter((o) => (areas[o] ?? 0) > -area && contains([rings[o] ?? []], inside)).sort((p, q) => (areas[p] ?? 0) - (areas[q] ?? 0))[0];
    if (owner === undefined) return;
    pieceOf.set(i, pieceOf.get(owner) ?? 0);
    const clean = tidy(ring);
    if (clean.length > 2 && widthOf([clean]) > SLIVER_M) holes.set(owner, [...holes.get(owner) ?? [], clean]);
  });

  const parts = new Map<Edge, { left?: number; right?: number }>();
  for (const h of halves) {
    const piece = pieceOf.get(h.loop);
    if (h.edge.cut < 0 || piece === undefined) continue;
    parts.set(h.edge, { ...parts.get(h.edge), [h.from === h.edge.start ? 'left' : 'right']: piece });
  }
  const seams: { line: Point[]; readonly left: number; readonly right: number; end: number }[] = [];
  for (const [edge, { left, right }] of [...parts].sort(([p], [q]) => p.cut - q.cut)) {
    if (left === undefined || right === undefined || left === right) continue;
    const last = seams[seams.length - 1];
    const end = edge.start === edge.a ? edge.b : edge.a;
    if (last && last.end === edge.start && last.left === left && last.right === right) {
      last.line.push(corners.at(end));
      last.end = end;
    } else {
      seams.push({ line: [corners.at(edge.start), corners.at(end)], left, right, end });
    }
  }
  return {
    pieces: outer.map((i) => ({ outline: tidy(rings[i] ?? []), holes: holes.get(i) ?? [] })),
    seams: seams.map(({ line, left, right }) => ({ line: straighten(line), left, right })),
  };
};

/** Drops corners on a straight stretch of an open line. */
const straighten = (line: readonly Point[]): Point[] => line.filter((p, i) => {
  const [a, b] = [line[i - 1], line[i + 1]];
  return !a || !b || distance(nearestOn(segment(a, b), p), p) > SNAP_M;
});
