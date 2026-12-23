import type { Point } from '../../core/geometry.ts';
import { sourcePath } from '../flatten.ts';
import type { Source } from './classify.ts';
import { Groups, SegmentIndex, boxOf, distance, grow } from './segments.ts';
import type { Box, Segment } from './segments.ts';

/** What the drawing says about one room. */
export interface RoomTag {
  readonly number?: string;
  readonly name?: string;
  readonly nameEn?: string;
  readonly ceilingHeightM?: { readonly value: number; readonly sourceRef: readonly string[] };
  readonly statedAreaM2?: number;
  /** The place the tag speaks of: the tip of its leader line, or the tag itself. */
  readonly at: Point;
  readonly sourceRef: readonly string[];
}

interface Label {
  readonly text: string;
  readonly at: Point;
  readonly height: number;
  readonly rotation: number;
  readonly index: number;
}

/** Distance from a room number to the other lines of its tag, in text heights. */
const REACH = 10;
/** Largest box of a tag, in text heights. */
const MAX_BOX = 40;
const TOUCH_M = 0.01;

const outsideOf = ([x0, y0, x1, y1]: Box, [x, y]: Point): number => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));

/** Metres from a number written in metres or millimetres, or null when no ceiling is that high. */
const heightM = (text: string): number | null => {
  const value = Number(/^\d{1,2},\d{3}$/.test(text) ? text.replace(',', '') : text.replace(',', '.'));
  const metres = value >= 100 ? value / 1000 : value;
  return metres >= 1.8 && metres <= 40 ? metres : null;
};

export const findTags = (source: Source): RoomTag[] => {
  const { flat, profile } = source;
  const rule = (text: string) => new RegExp(text, 'iu');
  const [number, ceiling, area] = [rule(profile.labels.number), rule(profile.labels.ceiling), rule(profile.labels.area)];
  const labels = flat.texts.flatMap((t, index): Label[] => {
    const text = t.text.replace(/\s+/g, ' ').trim();
    return source.textCategory(index) === 'room-tag' && /[\p{L}\p{N}]/u.test(text)
      ? [{ text, at: source.point(t.x, t.y), height: t.height * source.metresPerUnit, rotation: t.rotation, index }] : [];
  });

  const ceilingOf = (l: Label) => {
    const found = ceiling.exec(l.text)?.[1];
    return found === undefined ? null : heightM(found);
  };
  // "2700" can be a room number or a ceiling height. Next to a clear room number it is a height.
  const clear = labels.filter((l) => number.test(l.text) && ceilingOf(l) === null);
  const isNear = (a: Label, b: Label) => distance(a.at, b.at) <= REACH * Math.max(a.height, b.height);
  // Closed outlines are the boxes of tags; open lines are leaders.
  const lines: Segment[] = [];
  const boxes: Box[] = [];
  for (const i of source.indices('room-tag')) {
    const points = source.stretches(i).flat();
    const [first, last] = [points[0], points[points.length - 1]];
    if (!first || !last || source.entity(i)?.type === 'HATCH' || source.entity(i)?.type === 'SOLID') continue;
    if (points.length > 3 && distance(first, last) < TOUCH_M) boxes.push(boxOf(points));
    else points.slice(1).forEach((b, k) => { const a = points[k]; if (a) lines.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], shape: i }); });
  }
  const index = new SegmentIndex(lines);

  const fits = (b: Box, height: number) => b[2] - b[0] <= MAX_BOX * height && b[3] - b[1] <= MAX_BOX * height;

  const seeds = [...clear, ...labels.filter((l) => number.test(l.text) && ceilingOf(l) !== null && !clear.some((c) => isNear(c, l)))];
  const members = new Map(seeds.map((s) => [s, [s]]));
  // What stands in the box of a tag belongs to it, and nothing else does. A box around the number alone says nothing.
  const frames = new Map(seeds.map((s) => [s, boxes.filter((b) => fits(b, s.height) && outsideOf(b, s.at) === 0 && labels.some((l) => l !== s && outsideOf(b, l.at) === 0))]));
  const belongs = (s: Label, l: Label) => {
    const own = frames.get(s) ?? [];
    return own.length > 0 ? own.some((b) => outsideOf(b, l.at) === 0) : isNear(s, l);
  };
  const loose: Label[] = [];
  for (const l of labels) {
    if (members.has(l)) continue;
    const seed = seeds.filter((s) => belongs(s, l)).sort((a, b) => distance(a.at, l.at) - distance(b.at, l.at))[0];
    if (seed) members.get(seed)?.push(l);
    else loose.push(l);
  }
  const groups = new Groups(loose.length);
  loose.forEach((a, i) => {
    loose.slice(i + 1).forEach((b, k) => {
      if (distance(a.at, b.at) <= 2.5 * Math.max(a.height, b.height)) groups.join(i, i + 1 + k);
    });
  });
  const tags = [...members.values(), ...groups.lists().map((list) => list.flatMap((i) => loose[i] ?? []))];

  // Leader lines: lines joined at their ends. A line that only divides a box has no end away from it.
  const chains = new Groups(lines.length);
  const ends: { readonly at: Point; readonly line: number; readonly free: boolean }[] = lines.flatMap((s, i) => ([[s.x1, s.y1], [s.x2, s.y2]] as const).map((p) => {
    const touching = index.near(grow([p[0], p[1], p[0], p[1]], TOUCH_M)).filter((k) => {
      const o = lines[k];
      return o && k !== i && Math.min(distance([o.x1, o.y1], p), distance([o.x2, o.y2], p)) < TOUCH_M;
    });
    for (const k of touching) chains.join(i, k);
    return { at: p, line: i, free: touching.length === 0 };
  }));
  const endsOf = new Map<number, (typeof ends)[number][]>();
  for (const e of ends) {
    const chain = chains.find(e.line);
    endsOf.set(chain, [...endsOf.get(chain) ?? [], e]);
  }

  const places = tags.map((list) => {
    const height = Math.max(...list.map((l) => l.height));
    let box = boxOf(list.map((l) => l.at));
    const own = grow(box, height);
    for (const b of boxes) {
      if (b[0] > own[2] || b[2] < own[0] || b[1] > own[3] || b[3] < own[1] || !fits(b, height)) continue;
      box = boxOf([[box[0], box[1]], [box[2], box[3]], [b[0], b[1]], [b[2], b[3]]]);
    }
    return { box, height, centre: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] as Point };
  });
  // Tags often stand in a column, closer to each other than their text is high. The nearest leader comes first, and each leads from one tag only.
  const options = places.flatMap(({ box, height, centre }, tag) => [...new Set(index.near(grow(box, height)).map((i) => chains.find(i)))].flatMap((chain) => {
    const own = endsOf.get(chain) ?? [];
    const start = own.map((e) => ({ gap: outsideOf(box, e.at), far: distance(e.at, centre) })).sort((a, b) => a.gap - b.gap || a.far - b.far)[0];
    const tip = own.filter((e) => e.free).sort((a, b) => outsideOf(box, b.at) - outsideOf(box, a.at))[0];
    return start && start.gap <= height && tip && outsideOf(box, tip.at) > 1.5 * height ? [{ tag, chain, tip: tip.at, ...start }] : [];
  })).sort((a, b) => a.gap - b.gap || a.far - b.far);
  const tips = new Map<number, Point>();
  const taken = new Set<number>();
  for (const o of options) {
    if (tips.has(o.tag) || taken.has(o.chain)) continue;
    tips.set(o.tag, o.tip);
    taken.add(o.chain);
  }

  return tags.flatMap((list, tag): RoomTag[] => {
    const seed = members.has(list[0] as Label) ? list[0] : undefined;
    // Read from top to bottom, then along the line.
    const order = [...list].sort((a, b) => {
      const [c, s] = [Math.cos(a.rotation), Math.sin(a.rotation)];
      const [dx, dy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
      const up = -dx * s + dy * c;
      return Math.abs(up) > a.height / 2 ? up : -(dx * c + dy * s);
    });
    const names: string[] = [];
    const path = (l: Label) => sourcePath(flat, flat.texts[l.index]?.placement ?? -1, flat.texts[l.index]?.handle ?? '');
    let [height, stated]: [RoomTag['ceilingHeightM'], number | undefined] = [undefined, undefined];
    for (const l of order) {
      if (l === seed) continue;
      const size = area.exec(l.text)?.[1];
      const value = ceilingOf(l);
      if (size !== undefined) stated = Number(size.replaceAll(',', ''));
      else if (value !== null) height ??= { value, sourceRef: path(l) };
      else names.push(l.text);
    }
    const first = seed ?? order.find((l) => names.includes(l.text));
    if (!first) return [];
    const korean = names.filter((n) => /[ㄱ-ㆎ가-힣]/.test(n));
    const others = names.filter((n) => !korean.includes(n));
    const [name, nameEn] = korean.length > 0 ? [korean.join(' '), others.join(' ')] : [others.join(' '), ''];
    return [{
      ...(seed ? { number: seed.text } : {}), ...(name ? { name } : {}), ...(nameEn ? { nameEn } : {}),
      ...(height ? { ceilingHeightM: height } : {}), ...(stated !== undefined && stated > 0 ? { statedAreaM2: stated } : {}),
      at: tips.get(tag) ?? places[tag]?.centre ?? first.at, sourceRef: path(first),
    }];
  });
};
