import { KR_GENERIC } from '../../src/cad/profile/kr-generic.ts';
import type { Profile } from '../../src/cad/profile/profile.ts';
import type { Point } from '../../src/core/geometry.ts';
import { EOF, block, section } from './helpers.ts';

type Tag = readonly [number, string | number];
type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/** How one office draws. The same building in another style must give the same rooms. */
export interface Style {
  readonly layers: { readonly wall: string; readonly door: string; readonly window: string; readonly column: string; readonly tag: string; readonly furniture: string; readonly equipment: string; readonly boundary: string };
  readonly insunits: number;
  readonly metresPerUnit: number;
  readonly rotationDeg: number;
  readonly originM: Point;
  /** Doors as inserted blocks, mirrored where needed, or as single lines. */
  readonly doorBlocks: boolean;
  /** Text above the name, such as "A101", and the ceiling line. */
  readonly tag: (room: Room) => readonly string[];
  readonly leaders: boolean;
  /** Distance of further lines inside both faces of a wall, such as the inner side of a plasterboard. */
  readonly boardM?: number;
  /** Draws doors and windows over walls that are not interrupted. */
  readonly uncut?: boolean;
  /** Tags are blocks with attributes, some of them mirrored. */
  readonly tagBlocks?: boolean;
}
export interface Room {
  readonly number: string;
  readonly name: string;
  readonly ceilingM?: number;
  readonly at: Point;
}
export interface Door {
  /** Jambs on the axis of the wall; the leaf hangs on the first. */
  readonly from: Point;
  readonly to: Point;
  /** 1 opens to the left of from-to, -1 to the right. */
  readonly side: 1 | -1;
}

export const STYLE_A: Style = {
  layers: { wall: 'A-WALL', door: 'A-DOR1', window: 'A-WIN', column: 'S-COL', tag: 'ROM', furniture: 'I-FUR', equipment: 'M-EQ', boundary: 'A-AREA' },
  insunits: 4, metresPerUnit: 0.001, rotationDeg: 0, originM: [187.3, 133.7], doorBlocks: false,
  tag: (r) => [r.number, r.name, r.ceilingM === undefined ? '-' : `CH:${(r.ceilingM * 1000).toLocaleString('en-US')}`], leaders: true,
};

/** Collects a building in metres and writes it as a drawing. */
export class PlanBuilder {
  readonly #style: Style;
  readonly #entities: Tag[] = [];
  readonly #blocks: Tag[] = [];
  readonly #walls: { rect: Rect; openings: (readonly [number, number])[] }[] = [];
  #handle = 256;

  constructor(style: Style) {
    this.#style = style;
  }

  #next(): string {
    return (this.#handle += 1).toString(16).toUpperCase();
  }

  #to([x, y]: Point): Point {
    const { rotationDeg, originM, metresPerUnit } = this.#style;
    const [c, s] = [Math.cos((rotationDeg * Math.PI) / 180), Math.sin((rotationDeg * Math.PI) / 180)];
    return [(c * x - s * y + originM[0]) / metresPerUnit, (s * x + c * y + originM[1]) / metresPerUnit];
  }

  line(a: Point, b: Point, layer: string): this {
    const [p, q] = [this.#to(a), this.#to(b)];
    this.#entities.push([0, 'LINE'], [5, this.#next()], [8, layer], [10, p[0]], [20, p[1]], [11, q[0]], [21, q[1]]);
    return this;
  }

  polyline(points: readonly Point[], layer: string, closed = true): this {
    this.#entities.push([0, 'LWPOLYLINE'], [5, this.#next()], [8, layer], [90, points.length], [70, closed ? 1 : 0], ...points.flatMap((p): Tag[] => {
      const [x, y] = this.#to(p);
      return [[10, x], [20, y]];
    }));
    return this;
  }

  text(at: Point, text: string, heightM: number, layer: string): this {
    const [x, y] = this.#to(at);
    this.#entities.push([0, 'TEXT'], [5, this.#next()], [8, layer], [10, x], [20, y], [40, heightM / this.#style.metresPerUnit], [50, this.#style.rotationDeg], [1, text]);
    return this;
  }

  /** Wall along x or y. Openings are cut later, by `door` and `window`. */
  wall(...rect: Rect): this {
    this.#walls.push({ rect, openings: [] });
    return this;
  }

  /** Cuts the wall that contains the middle of the opening. */
  gap(from: Point, to: Point): this {
    const [mx, my] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const wall = this.#walls.find(({ rect: [x0, y0, x1, y1] }) => mx > x0 && mx < x1 && my > y0 && my < y1);
    if (!wall) throw new Error('no wall here');
    const flat = Math.abs(to[0] - from[0]) > Math.abs(to[1] - from[1]);
    wall.openings.push(flat ? [Math.min(from[0], to[0]), Math.max(from[0], to[0])] : [Math.min(from[1], to[1]), Math.max(from[1], to[1])]);
    return this;
  }

  /** Gap for a door or window that is drawn separately. */
  opening(from: Point, to: Point): this {
    return this.#style.uncut ? this : this.gap(from, to);
  }

  door({ from, to, side }: Door, cut = true): this {
    if (cut && !this.#style.uncut) this.gap(from, to);
    const { layers, doorBlocks, rotationDeg, metresPerUnit } = this.#style;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const width = Math.hypot(dx, dy);
    const direction = (Math.atan2(dy, dx) * 180) / Math.PI;
    const [x, y] = this.#to(from);
    if (doorBlocks) {
      if (this.#blocks.length === 0) {
        this.#blocks.push(...block('LEAF', [0, 'LINE'], [5, 'B1'], [8, '0'], [10, 0], [20, 0], [11, 0], [21, 1], [0, 'ARC'], [5, 'B2'], [8, '0'], [10, 0], [20, 0], [40, 1], [50, 0], [51, 90]));
      }
      const scale = width / metresPerUnit;
      this.#entities.push([0, 'INSERT'], [5, this.#next()], [8, layers.door], [2, 'LEAF'], [10, x], [20, y], [41, scale], [42, scale * side], [43, 1], [50, direction + rotationDeg]);
      return this;
    }
    this.line(from, [from[0] - (dy * side), from[1] + (dx * side)], layers.door);
    const start = direction + rotationDeg;
    this.#entities.push([0, 'ARC'], [5, this.#next()], [8, layers.door], [10, x], [20, y], [40, width / metresPerUnit], [50, side > 0 ? start : start - 90], [51, side > 0 ? start + 90 : start]);
    return this;
  }

  /** Door that swings to both sides: a half circle. */
  swingDoor(from: Point, to: Point): this {
    this.gap(from, to);
    const direction = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
    return this.arc(from, Math.hypot(to[0] - from[0], to[1] - from[1]), direction - 90, direction + 90, this.#style.layers.door);
  }

  window(from: Point, to: Point): this {
    if (!this.#style.uncut) this.gap(from, to);
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const width = Math.hypot(dx, dy);
    for (const o of [-0.03, 0.03]) {
      const [nx, ny] = [(-dy / width) * o, (dx / width) * o];
      this.line([from[0] + nx, from[1] + ny], [to[0] + nx, to[1] + ny], this.#style.layers.window);
    }
    return this;
  }

  /** Tag beside the room with a leader into it, or inside the room. */
  room(room: Room, tagAt: Point = room.at): this {
    const { layers, leaders, tag, tagBlocks, metresPerUnit: k, rotationDeg } = this.#style;
    if (tagBlocks) {
      if (!this.#blocks.some((t) => t[1] === 'TAG')) this.#blocks.push(...block('TAG', [0, 'LINE'], [5, 'B9'], [8, '0'], [10, 0], [20, -0.2 / k], [11, 1 / k], [21, -0.2 / k]));
      const [x, y] = this.#to(tagAt);
      const mirrored = room.number.endsWith('1');
      this.#entities.push([0, 'INSERT'], [5, this.#next()], [8, layers.tag], [66, 1], [2, 'TAG'], [10, x], [20, y], [41, mirrored ? -1 : 1], [50, rotationDeg]);
      tag(room).forEach((text, i) => {
        const [tx, ty] = this.#to([tagAt[0], tagAt[1] - i * 0.3]);
        this.#entities.push([0, 'ATTRIB'], [5, this.#next()], [8, layers.tag], [10, tx], [20, ty], [40, 0.15 / k], [1, text], [50, rotationDeg], [2, `T${String(i)}`], [70, 0]);
      });
      this.#entities.push([0, 'SEQEND']);
    } else {
      tag(room).forEach((text, i) => { this.text([tagAt[0], tagAt[1] - i * 0.3], text, 0.15, layers.tag); });
    }
    if (leaders && tagAt !== room.at) {
      this.polyline([[tagAt[0] - 0.2, tagAt[1] - 0.9], [tagAt[0] + 1.4, tagAt[1] - 0.9], [tagAt[0] + 1.4, tagAt[1] + 0.3], [tagAt[0] - 0.2, tagAt[1] + 0.3]], layers.tag);
      this.line([tagAt[0] + 0.5, tagAt[1] - 0.9], room.at, layers.tag);
    }
    return this;
  }

  /** Places a block with the given content, in metres, at a point. */
  blockOf(name: string, layer: string, parts: readonly (readonly [Point, Point])[], places: readonly { readonly at: Point; readonly turn?: number; readonly mirror?: boolean }[]): this {
    const k = 1 / this.#style.metresPerUnit;
    this.#blocks.push(...block(name, ...parts.flatMap(([a, b], i): Tag[] => [[0, 'LINE'], [5, `${name}${String(i)}`], [8, layer], [10, a[0] * k], [20, a[1] * k], [11, b[0] * k], [21, b[1] * k]])));
    for (const p of places) {
      const [x, y] = this.#to(p.at);
      this.#entities.push([0, 'INSERT'], [5, this.#next()], [8, '0'], [2, name], [10, x], [20, y], [41, p.mirror ? -1 : 1], [50, (p.turn ?? 0) + this.#style.rotationDeg]);
    }
    return this;
  }

  arc(centre: Point, radiusM: number, fromDeg: number, toDeg: number, layer: string): this {
    const [x, y] = this.#to(centre);
    const { rotationDeg, metresPerUnit } = this.#style;
    this.#entities.push([0, 'ARC'], [5, this.#next()], [8, layer], [10, x], [20, y], [40, radiusM / metresPerUnit], [50, fromDeg + rotationDeg], [51, toDeg + rotationDeg]);
    return this;
  }

  /** `trim` leaves out wall lines inside other walls, as after the TRIM command. */
  build(options: { readonly trim?: boolean; readonly shortenM?: number } = {}): string {
    const { layers, insunits } = this.#style;
    const short = options.shortenM ?? 0;
    for (const { rect: [x0, y0, x1, y1], openings } of this.#walls) {
      const flat = x1 - x0 >= y1 - y0;
      const [from, to, low, high] = flat ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
      const p = (t: number, o: number): Point => (flat ? [t, o] : [o, t]);
      let at = from;
      const stretches = [...openings].sort((a, b) => a[0] - b[0]).map(([a, b]) => { const s = [at, a] as const; at = b; return s; });
      for (const [a, b] of [...stretches, [at, to] as const]) {
        const cut = options.trim === false ? [] : this.#walls.filter((w) => w.rect !== undefined && !(w.rect[0] === x0 && w.rect[1] === y0 && w.rect[2] === x1 && w.rect[3] === y1)).map((w) => w.rect);
        const draw = (u0: number, u1: number, face: number, across: boolean) => {
          // Remove what lies strictly inside another wall.
          let left: (readonly [number, number])[] = [[u0, u1]];
          for (const r of cut) {
            const [ra, rb, rl, rh] = flat !== across ? [r[0], r[2], r[1], r[3]] : [r[1], r[3], r[0], r[2]];
            if (face <= rl - 1e-9 || face >= rh + 1e-9) continue;
            left = left.flatMap(([s, e]): (readonly [number, number])[] => [[s, Math.min(e, ra)] as const, [Math.max(s, rb), e] as const].filter(([v, w]) => w - v > 1e-6));
          }
          for (const [s, e] of left) this.line(across ? p(face, s) : p(s, face), across ? p(face, e) : p(e, face), layers.wall);
        };
        draw(a + (a === from ? short : 0), b - (b === to ? short : 0), low, false);
        draw(a + (a === from ? short : 0), b - (b === to ? short : 0), high, false);
        const board = this.#style.boardM;
        if (board !== undefined) for (const face of [low + board, high - board]) this.line(p(a, face), p(b, face), layers.wall);
        for (const end of [a, b]) if (end !== from && end !== to) draw(low, high, end, true);
      }
    }
    return section('HEADER', [9, '$ACADVER'], [1, 'AC1027'], [9, '$INSUNITS'], [70, insunits])
      + section('BLOCKS', ...this.#blocks) + section('ENTITIES', ...this.#entities) + EOF;
  }
}

/** Net floor areas of `office`, computed by hand from the faces of the walls. */
export const OFFICE_AREAS: Readonly<Record<string, number>> = {
  T1: 5.8 * 4.7, T2: 5.9 * 4.7, T3: 7.7 * 4.7, B1: 7.8 * 4.8 - 0.4 * 0.4, B2: 5.9 * 4.8, B3: 5.7 * 4.8, C1: 19.6 * 1.9,
};

/** Six rooms on both sides of a corridor: 20 m by 12 m, outer walls 0.2 m, inner walls 0.1 m. */
export const office = (style: Style): PlanBuilder => {
  const { layers } = style;
  return new PlanBuilder(style)
    .wall(0, 0, 20, 0.2).wall(0, 11.8, 20, 12).wall(0, 0, 0.2, 12).wall(19.8, 0, 20, 12)
    .wall(0.2, 5, 19.8, 5.1).wall(0.2, 7, 19.8, 7.1)
    .wall(6, 7.1, 6.1, 11.8).wall(12, 7.1, 12.1, 11.8).wall(8, 0.2, 8.1, 5).wall(14, 0.2, 14.1, 5)
    .door({ from: [1, 7.05], to: [1.9, 7.05], side: 1 })
    .door({ from: [8.9, 7.05], to: [8, 7.05], side: -1 })
    .door({ from: [12.1, 7.05], to: [13, 7.05], side: 1 })
    // Double door.
    .opening([2, 5.05], [3.8, 5.05]).door({ from: [2, 5.05], to: [2.9, 5.05], side: -1 }, false).door({ from: [3.8, 5.05], to: [2.9, 5.05], side: 1 }, false)
    .door({ from: [9, 5.05], to: [9.9, 5.05], side: -1 })
    .door({ from: [19.7, 5.05], to: [18.8, 5.05], side: 1 })
    .door({ from: [0.1, 5.5], to: [0.1, 6.5], side: -1 })
    .window([1, 11.9], [5, 11.9]).window([7, 11.9], [9, 11.9]).window([19.9, 8], [19.9, 11]).window([2, 0.1], [6, 0.1])
    .polyline([[4, 2], [4.4, 2], [4.4, 2.4], [4, 2.4]], layers.column)
    .room({ number: 'T1', name: '회의실', ceilingM: 2.7, at: [3, 9] }, [-4, 12])
    .room({ number: 'T2', name: '사무실', ceilingM: 2.4, at: [9, 9] })
    .room({ number: 'T3', name: '자료실', at: [16, 9] }, [22, 12])
    .room({ number: 'B1', name: '작업장', ceilingM: 4.5, at: [2.5, 2.5] })
    // This tag stands in the corridor.
    .room({ number: 'B2', name: '휴게실', ceilingM: 2.4, at: [11, 2.5] }, [13, 6.7])
    .room({ number: 'B3', name: '창고', at: [17, 2.5] }, [22, 3])
    .room({ number: 'C1', name: '복도', ceilingM: 2.4, at: [6, 6] })
    .blockOf('DESK', layers.furniture, [[[0, 0], [1.4, 0]], [[1.4, 0], [1.4, 0.7]], [[1.4, 0.7], [0, 0.7]], [[0, 0.7], [0, 0]]], [{ at: [7, 8] }, { at: [10, 8], turn: 90 }, { at: [9, 10.5], mirror: true }])
    .polyline([[15, 1], [17, 1], [17, 2], [15, 2]], layers.equipment).polyline([[15.4, 1.4], [15.8, 1.4], [15.8, 1.6], [15.4, 1.6]], layers.equipment)
    .polyline([[-0.1, 5.05], [8.05, 5.05], [8.05, 0.1], [0.1, 0.1]], layers.boundary);
};

/** Another office: inches, other layer names, room names without numbers, plasterboard walls with four lines, doors as blocks. */
export const STYLE_B: Style = {
  layers: { wall: 'P-01 PARTN', door: 'P-02', window: 'P-03 GLZ', column: 'P-05 PIL', tag: 'T-NAME', furniture: 'F-01', equipment: 'F-09 MC', boundary: 'T-ZONE' },
  insunits: 1, metresPerUnit: 0.0254, rotationDeg: 0, originM: [0, 0], doorBlocks: true, boardM: 0.0125,
  tag: (r) => [r.name, ...(r.ceilingM === undefined ? [] : [`H=${String(r.ceilingM)}`])], leaders: false,
};

/** What a user would write for the drawings of `STYLE_B`. */
export const PROFILE_B: Profile = {
  ...KR_GENERIC,
  id: 'office-b',
  layers: [
    { match: '^P-01', category: 'wall' }, { match: '^P-02', category: 'door' }, { match: '^P-03', category: 'window' }, { match: '^P-04', category: 'shutter' },
    { match: '^P-05', category: 'column' }, { match: '^T-NAME', category: 'room-tag' }, { match: '^F-09', category: 'equipment' }, { match: '^F-', category: 'furniture' },
  ],
  labels: { ...KR_GENERIC.labels, ceiling: '^H\\s*=\\s*([\\d.,]+)$' },
};

/** Net floor areas of `factory` by room name. Rooms that only an open passage divides may differ by half the wall between them. */
export const FACTORY_AREAS: Readonly<Record<string, number>> = {
  생산홀: 24.7 * 23.4 - 4 * 3 - 0.5 * 0.5, 제어실: 3.8 * 2.8, 검사실: 6.9 * 5.9, 포장실: 7.6 * 5.9, 자재실: 4.9 * 9.7, 전실: 1.9 * 4.7, 통로: 1.9 * 5,
  전시실: 7.6 * 9.7 - (9 - (Math.PI * 9) / 4), '설계팀 · 구매팀': 14.6 * 7.6,
};

/** Production hall with a control room inside, open-plan offices, a curved wall, and openings of every kind: 40 m by 24 m. */
export const factory = (style: Style): PlanBuilder => {
  const { layers } = style;
  return new PlanBuilder(style)
    .wall(0, 0, 40, 0.3).wall(0, 23.7, 40, 24).wall(0, 0, 0.3, 24).wall(39.7, 0, 40, 24)
    .wall(25, 0.3, 25.1, 23.7).wall(25.1, 16, 39.7, 16.1).wall(25.1, 10, 39.7, 10.1)
    .wall(32, 10.1, 32.1, 16).wall(30, 0.3, 30.1, 10).wall(32, 0.3, 32.1, 10)
    .wall(10, 10, 14, 10.1).wall(10, 12.9, 14, 13).wall(10, 10, 10.1, 13).wall(13.9, 10, 14, 13)
    .arc([36.7, 3.3], 3, 270, 360, layers.wall)
    // Shutter, sliding door, passage without a door, and a hole in the outer wall.
    .gap([0.15, 4], [0.15, 8]).line([0.15, 4], [0.15, 8], 'P-04 SHUT')
    .gap([25.05, 18], [25.05, 20]).line([25.03, 18], [25.03, 19.05], layers.door).line([25.07, 18.95], [25.07, 20], layers.door)
    .gap([32.05, 12], [32.05, 13.5]).gap([27, 0.15], [28, 0.15])
    .door({ from: [25.05, 11], to: [25.05, 12], side: -1 }).door({ from: [25.05, 2], to: [25.05, 3], side: -1 })
    .door({ from: [35, 16.05], to: [36, 16.05], side: 1 }).swingDoor([30.6, 10.05], [31.5, 10.05])
    .door({ from: [36, 10.05], to: [37, 10.05], side: -1 }).door({ from: [32.05, 1], to: [32.05, 2], side: -1 })
    .door({ from: [30.6, 0.15], to: [31.5, 0.15], side: 1 }).door({ from: [11, 10.05], to: [12, 10.05], side: 1 })
    // Double door from wall to wall across the corridor.
    .door({ from: [30.1, 5], to: [31.05, 5], side: 1 }, false).door({ from: [32, 5], to: [31.05, 5], side: -1 }, false)
    .polyline([[5, 15], [5.5, 15], [5.5, 15.5], [5, 15.5]], layers.column)
    .room({ number: '', name: '생산홀', ceilingM: 6.5, at: [18, 6] }).room({ number: '', name: '제어실', ceilingM: 2.6, at: [11.5, 11.6] })
    .room({ number: '', name: '설계팀', at: [28, 20] }).room({ number: '', name: '구매팀', at: [36, 20] })
    .room({ number: '', name: '검사실', ceilingM: 3, at: [28, 13] }).room({ number: '', name: '포장실', ceilingM: 3, at: [35, 13] })
    .room({ number: '', name: '자재실', at: [27, 5] }).room({ number: '', name: '전실', at: [30.6, 3] }).room({ number: '', name: '통로', at: [30.6, 7.5] })
    .room({ number: '', name: '전시실', at: [35, 6] })
    .text([0.6, 6], '4000x3500', 0.15, 'T-SIZE');
};
