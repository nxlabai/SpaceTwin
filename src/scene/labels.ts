import type { Point } from '../core/geometry.ts';
import { viewer } from './camera.ts';
import type { Camera, Seen } from './camera.ts';

/** Rough width of a text in units of its size: Korean letters are square, Latin ones a little over half as wide. */
export const textWidth = (text: string): number => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x1100 ? 1 : 0.6), 0);

export interface LabelRequest {
  readonly id: string;
  readonly text: string;
  /** Middle of the widest place in the room, and how wide and high it is. */
  readonly at: Point;
  readonly widthM: number;
  readonly heightM: number;
  /** Labels that matter more get their place first. */
  readonly weight: number;
}
export interface Label {
  readonly id: string;
  readonly lines: readonly string[];
  /** Middle of the label. */
  readonly at: Point;
  /** Written from bottom to top, in a corridor for example. */
  readonly upright: boolean;
}

const LINE = 1.2;
/** How far a name may reach over the walls of its room, as a multiple of the room's width. */
const OVER = 1.15;

/** Two lines of about the same length, cut at a space where there is one. */
const halves = (text: string): readonly [string, string] | null => {
  const cuts = [...text].flatMap((c, i) => (c === ' ' || c === '·' ? [i] : []));
  const half = text.length / 2;
  const cut = cuts.sort((a, b) => Math.abs(a - half) - Math.abs(b - half))[0];
  if (cut === undefined) return null;
  const [first, second] = [text.slice(0, cut).trim(), text.slice(cut + 1).trim()];
  return first && second ? [first, second] : null;
};

/** Places names so that none covers another. A name that finds no place is left out; zooming in brings it back. */
export const placeLabels = (requests: readonly LabelRequest[], size: number): Label[] => {
  const boxes: (readonly [x0: number, y0: number, x1: number, y1: number])[] = [];
  const placed: Label[] = [];
  for (const { id, text, at: [x, y], widthM, heightM } of [...requests].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))) {
    const two = halves(text);
    const across = [[text], ...(two ? [two] : [])].find((lines) => Math.max(...lines.map(textWidth)) * size <= widthM * OVER && lines.length * LINE * size <= heightM);
    const upright = !across && textWidth(text) * size <= heightM && LINE * size <= widthM;
    if (!across && !upright) continue;
    const fitting = across ?? [text];
    const [along, thick] = [Math.max(...fitting.map(textWidth)) * size, fitting.length * LINE * size];
    const [w, h] = upright ? [thick, along] : [along, thick];
    const room = (heightM - h) / 2;
    const spot = [0, h * 1.1, -h * 1.1, h * 2.2, -h * 2.2].filter((d) => Math.abs(d) <= room).map((d): Point => [x, y + d])
      .find(([cx, cy]) => boxes.every(([x0, y0, x1, y1]) => cx - w / 2 >= x1 || cx + w / 2 <= x0 || cy - h / 2 >= y1 || cy + h / 2 <= y0));
    if (!spot) continue;
    boxes.push([spot[0] - w / 2, spot[1] - h / 2, spot[0] + w / 2, spot[1] + h / 2]);
    placed.push({ id, lines: fitting, at: spot, upright });
  }
  return placed;
};

/**
 * Room for a name on a floor seen from the side, in pixels: how far one gets from its middle to the left and right, and
 * up and down on the screen, without leaving the rectangle around it on the plan.
 */
export const roomSeen = ({ azimuthDeg, elevationDeg }: Camera, { pxPerM }: Seen, widthM: number, heightM: number): { readonly width: number; readonly height: number } => {
  const [s, c] = [Math.abs(Math.sin((azimuthDeg * Math.PI) / 180)), Math.abs(Math.cos((azimuthDeg * Math.PI) / 180))];
  const reach = (alongX: number, alongY: number) => Math.min(alongX < 1e-6 ? Infinity : widthM / alongX, alongY < 1e-6 ? Infinity : heightM / alongY);
  return { width: reach(c, s) * pxPerM, height: reach(s, c) * Math.sin((elevationDeg * Math.PI) / 180) * pxPerM };
};

/** How far below the cut of a wall in front a name has to end, in metres. */
const CLEAR_M = 0.6;
/**
 * Height at which a name over the middle of a room is not in front of the wall between the room and the viewer. In a
 * wide room that is the floor, in a narrow one the opening above its walls.
 */
export const nameHeight = (camera: Camera, [x, y]: Point, rings: readonly (readonly Point[])[], cutM: number): number => {
  const { place, direction } = viewer(camera);
  const [dx, dy] = direction ? [place[0], place[1]] : [place[0] - x, place[1] - y];
  const level = Math.hypot(dx, dy);
  if (level < 1e-6) return 0;
  const [ux, uy] = [dx / level, dy / level];
  const ways = rings.flatMap((ring) => ring.flatMap(([ax, ay], i): number[] => {
    const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
    const across = ux * (by - ay) - uy * (bx - ax);
    if (Math.abs(across) < 1e-9) return [];
    const way = ((ax - x) * (by - ay) - (ay - y) * (bx - ax)) / across;
    const on = ((ax - x) * uy - (ay - y) * ux) / across;
    return way > 0 && on >= 0 && on <= 1 ? [way] : [];
  }));
  if (ways.length === 0) return 0;
  return Math.min(cutM, Math.max(0, cutM + CLEAR_M - (Math.min(...ways) * place[2]) / level));
};
