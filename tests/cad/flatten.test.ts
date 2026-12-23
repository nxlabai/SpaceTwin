import { describe, expect, it } from 'vitest';
import { clean } from '../../src/cad/clean.ts';
import { flatten, sourcePath, stretchBounds } from '../../src/cad/flatten.ts';
import { summariseBlocks, summariseLayers } from '../../src/cad/inventory.ts';
import { EOF, HEADER, block, insert, line, read, section } from './helpers.ts';

const layers = (...list: [name: string, flags: number, colour: number][]) =>
  section('TABLES', [0, 'TABLE'], [2, 'LAYER'], ...list.flatMap(([name, flags, colour]) => [[0, 'LAYER'], [2, name], [70, flags], [62, colour]] as const), [0, 'ENDTAB']);
type Tags = Parameters<typeof section>[1][];
const drawing = (blocks: Tags, entities: Tags, tables = '') =>
  read(HEADER + tables + section('BLOCKS', ...blocks) + section('ENTITIES', ...entities) + EOF);

describe('expanding blocks', () => {
  it('reports a block that contains itself and keeps the rest', async () => {
    const flat = flatten(await drawing(
      [...block('A', ...insert('1', 'B', 0, 0), ...line('2', 0, 0, 1, 0)), ...block('B', ...insert('3', 'a', 0, 0), ...line('4', 0, 0, 2, 0))],
      insert('5', 'A', 0, 0) as Tags,
    ));
    expect(flat.shapeCount).toBe(2);
    expect(flat.issues).toEqual([{ code: 'cyclic-block', subject: 'a', count: 1, handles: ['3'] }]);
  });

  it('reports a missing block', async () => {
    expect(flatten(await drawing([], insert('6', 'GONE', 0, 0) as Tags)).issues).toMatchObject([{ code: 'missing-block', subject: 'GONE' }]);
  });

  it('stops at the depth limit', async () => {
    const chain = Array.from({ length: 80 }, (_, i) => block(`L${String(i)}`, ...insert(`I${String(i)}`, `L${String(i + 1)}`, 0, 0))).flat() as Tags;
    const flat = flatten(await drawing(chain, insert('0', 'L0', 0, 0) as Tags));
    expect(flat.issues).toMatchObject([{ code: 'too-deep', count: 1 }]);
    expect(flat.maxDepth).toBe(64);
  });

  it('stops a small file that expands without end', async () => {
    const twice = (i: number) => block(`D${String(i)}`, ...insert('a', `D${String(i + 1)}`, 0, 0), ...insert('b', `D${String(i + 1)}`, 1, 0));
    const d = await drawing(Array.from({ length: 40 }, (_, i) => twice(i)).flat() as Tags, insert('0', 'D0', 0, 0) as Tags);
    expect(() => flatten(d, { maxObjects: 10_000 })).toThrow(expect.objectContaining({ code: 'too-large' }) as Error);
    const array = await drawing(block('E') as Tags, insert('1', 'E', 0, 0, [70, 1e6], [71, 1e6]) as Tags);
    expect(() => flatten(array)).toThrow(expect.objectContaining({ code: 'too-large' }) as Error);
  });

  it('gives layer 0 the layer of the insert, also through several levels', async () => {
    const d = await drawing(
      [...block('IN', ...line('1', 0, 0, 1, 0)), ...block('OUT', ...insert('2', 'IN', 0, 0))],
      [[0, 'INSERT'], [5, '3'], [8, 'FURN'], [2, 'OUT'], [10, 0], [20, 0]],
    );
    const flat = flatten(d);
    expect(d.layers[flat.shapeLayer[0]!]!.name).toBe('FURN');
    expect(sourcePath(flat, flat.shapePlacement[0]!, '1')).toEqual(['3', '2', '1']);
  });

  it('hides everything in a frozen insert but only layer 0 in a switched-off one', async () => {
    const content = block('B', ...line('1', 0, 0, 1, 0), ...line('2', 0, 0, 2, 0, 'WALL')) as Tags;
    const on = (layer: string): Tags => [[0, 'INSERT'], [5, 'I'], [8, layer], [2, 'B'], [10, 0], [20, 0]];
    const tables = layers(['WALL', 0, 7], ['ICE', 1, 7], ['DARK', 0, -7]);
    const handles = async (layer: string, includeHidden = false) => {
      const flat = flatten(await drawing(content, on(layer), tables), { includeHidden });
      return Array.from(flat.shapeEntity, (e) => flat.entities[e]!.handle);
    };
    expect(await handles('ICE')).toEqual([]);
    expect(await handles('DARK')).toEqual(['2']);
    expect(await handles('ICE', true)).toEqual(['1', '2']);
  });

  it('marks mirrored text and keeps its reading direction', async () => {
    const text = [[0, 'TEXT'], [5, 'T'], [8, '0'], [10, 100], [20, 0], [40, 10], [1, 'A']] as const;
    const flat = flatten(await drawing(block('B', ...text) as Tags, [...insert('1', 'B', 0, 0, [41, -2], [42, 2]), ...insert('2', 'B', 0, 0, [50, 90])] as Tags));
    expect(flat.texts[0]).toMatchObject({ x: -200, height: 20, mirrored: true });
    expect(Math.abs(flat.texts[0]!.rotation)).toBeCloseTo(Math.PI);
    expect(flat.texts[1]).toMatchObject({ height: 10, mirrored: false });
    expect(flat.texts[1]!.rotation).toBeCloseTo(Math.PI / 2);
  });
});

it.each([
  [[0, 0, 2, 0, 0, 1, 0, 2 * Math.PI], [-2, -1, 2, 1]],
  [[0, 0, 2, 0, 0, 2, 0, Math.PI / 2], [0, 0, 2, 2]],
  [[0, 0, 2, 0, 0, 2, Math.PI / 4, -Math.PI / 4], [Math.SQRT2, -Math.SQRT2, 2, Math.SQRT2]],
  [[3, 4, 1, 2], [1, 2, 3, 4]],
])('finds the box of %j', (stretch, box) => {
  stretchBounds(stretch, 0, stretch.length).forEach((v, i) => { expect(v).toBeCloseTo(box[i]!); });
});

describe('cleaning', () => {
  it('marks empty, repeated and far lines without deleting them', async () => {
    const grid = Array.from({ length: 200 }, (_, i) => line(`N${String(i)}`, i * 10, i * 5, i * 10 + 8, i * 5)).flat();
    const flat = flatten(await drawing([], [
      ...grid, ...line('Z', 5, 5, 5, 5), ...line('R', 8, 0, 0, 0), ...line('S', 8, 0, 0, 0, 'OTHER'), ...line('F', 1e7, 1e7, 1e7 + 1, 1e7),
    ] as Tags));
    const result = clean(flat, 0.01);
    expect(result.counts).toEqual({ 'zero-length': 1, duplicate: 1, 'far-away': 1 });
    expect([flat.shapeCount, result.usable.reduce((a, b) => a + b, 0)]).toEqual([204, 201]);
    expect(result.bounds).toEqual([0, 0, 1998, 995]);
  });

  it('does not guess what is far in a small drawing', async () => {
    const flat = flatten(await drawing([], [...line('1', 0, 0, 1, 0), ...line('2', 1e6, 0, 1e6 + 1, 0)] as Tags));
    expect(clean(flat, 0.01).counts['far-away']).toBe(0);
  });
});

describe('inventories', () => {
  it('gives equal pictures the same shape hash, whatever their name, order or base point', async () => {
    const chair = [line('1', 0, 0, 500, 0), line('2', 500, 0, 500, 400)];
    const moved = [line('3', 1500, 100, 1500, 500), line('4', 1000, 100, 1500, 100)];
    const d = await drawing([
      ...block('CHAIR', ...chair.flat()),
      [0, 'BLOCK'], [2, 'A$C1234'], [10, 1000], [20, 100], ...moved.flat(), [0, 'ENDBLK'],
      ...block('DESK', ...line('5', 0, 0, 1200, 0)),
    ] as Tags, [...insert('6', 'CHAIR', 0, 0), ...insert('7', 'chair', 9, 9), ...insert('8', 'A$C1234', 0, 0), ...insert('9', 'DESK', 0, 0)] as Tags);
    const [first, ...rest] = summariseBlocks(d, flatten(d));
    expect(first).toMatchObject({ name: 'CHAIR', placements: 2, entities: 2, size: [500, 400] });
    const shape = (name: string) => rest.find((b) => b.name === name)!.shape;
    expect(shape('A$C1234')).toBe(first!.shape);
    expect(shape('DESK')).not.toBe(first!.shape);
  });

  it('counts visible objects by layer and removes the prefix of bound references', async () => {
    const d = await drawing([], [...line('1', 0, 0, 1, 0, 'X-PLAN$0$A-WALL'), ...line('2', 0, 0, 1, 0, 'SITE|A-WALL')] as Tags);
    expect(summariseLayers(d, flatten(d)).map((l) => [l.shortName, l.counts, l.visible, l.hidden])).toEqual([
      ['A-WALL', { LINE: 1 }, 1, 0], ['A-WALL', { LINE: 1 }, 1, 0],
    ]);
  });
});
