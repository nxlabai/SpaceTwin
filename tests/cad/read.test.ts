import { describe, expect, it } from 'vitest';
import { readDxf } from '../../src/cad/dxf/read.ts';
import { plainMText, plainText } from '../../src/cad/dxf/text.ts';
import { detectFormat } from '../../src/cad/format.ts';
import { flatten } from '../../src/cad/flatten.ts';
import { EOF, HEADER, block, dxf, fixture, insert, line, pieces, read, section } from './helpers.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const issues = (d: { issues: readonly { code: string; subject: string; count: number }[] }) => d.issues.map((i) => `${i.code} ${i.subject} ${String(i.count)}`);

describe('format detection', () => {
  it.each([
    ['AC1015\0\0\0', { kind: 'dwg', version: 'AC1015' }],
    ['AC1032\0\0\0', { kind: 'dwg', version: 'AC1032' }],
    ['AutoCAD Binary DXF\r\n\u001a\0', { kind: 'dxf', binary: true }],
    ['  0\r\nSECTION\r\n', { kind: 'dxf', binary: false }],
    ['999\r\nLibreDWG 0.15\r\n  0\r\nSECTION\r\n', { kind: 'dxf', binary: false }],
    ['%PDF-1.7', { kind: 'unknown' }],
    ['', { kind: 'unknown' }],
  ])('recognises %j', (head, expected) => { expect(detectFormat(bytes(head))).toEqual(expected); });
});

describe('files that cannot be read', () => {
  it.each([
    ['a DWG file', 'AC1015\0\0', 'is-dwg'],
    ['a binary DXF file', 'AutoCAD Binary DXF\r\n\u001a\0', 'binary-dxf'],
    ['an empty file', '', 'not-dxf'],
    ['tags without a section', dxf([0, 'LINE'], [10, 1]), 'not-dxf'],
    ['a line that should be a group code', `${HEADER}zero\nLINE\n`, 'bad-group-code'],
  ])('rejects %s', async (_, text, code) => { await expect(read(text)).rejects.toMatchObject({ code }); });

  it('stops when the caller cancels', async () => {
    const controller = new AbortController();
    const load = readDxf(pieces(fixture('plan-r2018-utf8.dxf'), 4096), {
      signal: controller.signal, onProgress: (n) => { if (n > 8000) controller.abort(); },
    });
    await expect(load).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('damaged files', () => {
  it('keeps complete objects of a truncated file, drops the last one and says so', async () => {
    const whole = HEADER + section('ENTITIES', ...line('A1', 0, 0, 1, 0), ...line('A2', 0, 0, 2, 0));
    const d = await read(whole.slice(0, whole.lastIndexOf('21\n')));
    expect(d.modelSpace.map((e) => e.handle)).toEqual(['A1']);
    expect(issues(d)).toEqual(['truncated LINE 1']);
  });

  it.each(['abc', '', '1e999', 'NaN'])('drops an object with the coordinate %j and keeps the rest', async (bad) => {
    const text = HEADER + section('ENTITIES', [0, 'LINE'], [5, 'B1'], [10, bad], [20, 0], [11, 1], [21, 1], ...line('B2', 0, 0, 1, 1)) + EOF;
    const d = await read(text);
    expect(d.modelSpace.map((e) => e.handle)).toEqual(['B2']);
    expect(d.issues).toEqual([{ code: 'bad-number', subject: 'LINE', count: 1, handles: ['B1'] }]);
  });

  it('ends on angles too large to add a turn to', async () => {
    const arc = [[0, 'ARC'], [5, 'C'], [10, 0], [20, 0], [40, 1], [50, 1e300], [51, 0]] as const;
    const d = await read(HEADER + section('ENTITIES', ...arc) + EOF);
    expect(d.modelSpace).toHaveLength(1);
  });

  it('rejects a hatch that claims more points than the file has', async () => {
    const hatch = [[0, 'HATCH'], [5, 'D'], [2, 'SOLID'], [10, 0], [20, 0], [30, 0], [91, 1], [92, 2], [72, 0], [73, 1], [93, 4e9], [10, 0], [20, 0]] as const;
    expect(issues(await read(HEADER + section('ENTITIES', ...hatch) + EOF))).toEqual(['bad-number HATCH 1']);
  });

  it('counts what it does not support instead of dropping it silently', async () => {
    const d = await read(HEADER + section('ENTITIES', [0, '3DSOLID'], [5, 'E1'], [0, 'VERTEX'], [5, 'E2'], [10, 0], [20, 0], [0, 'POINT'], [10, 0], [20, 0]) + EOF);
    expect(issues(d).sort()).toEqual(['ignored POINT 1', 'orphan VERTEX 1', 'unsupported 3DSOLID 1']);
    expect([...d.recordCounts]).toEqual([['3DSOLID', 1], ['VERTEX', 1], ['POINT', 1]]);
  });
});

describe('geometry that is not stored completely', () => {
  it('joins the fit points of a spline without control points and says so', async () => {
    const spline = [[0, 'SPLINE'], [5, 'S'], [70, 8], [71, 3], [72, 0], [73, 0], [74, 3], [11, 0], [21, 0], [31, 0], [11, 5], [21, 5], [31, 0], [11, 9], [21, 0], [31, 0]] as const;
    const d = await read(HEADER + section('ENTITIES', ...spline) + EOF);
    expect(d.modelSpace[0]).toMatchObject({ stretches: [[0, 0, 0, 5, 5, 0], [5, 5, 0, 9, 0, 0]] });
    expect(issues(d)).toEqual(['approximated SPLINE 1']);
  });

  it('reports a dimension without its picture, and meshes', async () => {
    const mesh = [[0, 'POLYLINE'], [5, 'M'], [70, 64], [0, 'VERTEX'], [10, 0], [20, 0], [0, 'SEQEND']] as const;
    expect(issues(await read(HEADER + section('ENTITIES', [0, 'DIMENSION'], [5, 'N'], [10, 0], [20, 0], ...mesh) + EOF)).sort())
      .toEqual(['unsupported DIMENSION 1', 'unsupported POLYLINE 1']);
  });

  it('reads the direction vector of MTEXT when it comes after the angle', async () => {
    const text = [[0, 'MTEXT'], [10, 1], [20, 2], [40, 3], [1, 'A'], [50, 0], [11, 0], [21, 2], [31, 0]] as const;
    expect((await read(HEADER + section('ENTITIES', ...text) + EOF)).modelSpace[0]).toMatchObject({ along: [0, 3, 0], up: [-3, 0, 0] });
  });
});

describe('header and tables', () => {
  it('asks for units and code page when the file has none', async () => {
    const d = await read(section('ENTITIES', ...line('F', 0, 0, 1, 1)) + EOF);
    expect(d.metresPerUnit).toBeNull();
    expect(issues(d).sort()).toEqual(['no-code-page file 1', 'no-units $INSUNITS 0 1']);
  });

  it('lets the user correct a wrong encoding', async () => {
    const korean = pieces(fixture('plan-r2000-cp949.dxf'), 1 << 16);
    const wrong = await readDxf(korean, { encoding: 'windows-1252' });
    expect(wrong.layers.map((l) => l.name)).not.toContain('벽체');
    expect((await readDxf(korean, { encoding: 'euc-kr' })).layers.map((l) => l.name)).toContain('벽체');
  });

  it('matches layer names whatever their case and lists undefined layers', async () => {
    const table = section('TABLES', [0, 'TABLE'], [2, 'LAYER'], [0, 'LAYER'], [2, 'Wall'], [70, 1], [62, -7], [0, 'ENDTAB']);
    const d = await read(HEADER + table + section('ENTITIES', ...line('G1', 0, 0, 1, 0, 'WALL'), ...line('G2', 0, 0, 1, 0, 'New')) + EOF);
    expect(d.layers).toEqual([
      { name: 'Wall', frozen: true, off: true, defined: true }, { name: 'New', frozen: false, off: false, defined: false },
    ]);
  });

  it('ignores application data and links that repeat geometry codes', async () => {
    const noise = [[102, '{ACAD_REACTORS'], [10, 999], [102, '}'], [1001, 'APP'], [1010, 999]] as const;
    const d = await read(HEADER + section('ENTITIES', [0, 'LINE'], [5, 'H'], ...noise, [10, 1], [20, 2], [11, 3], [21, 4]) + EOF);
    expect(d.modelSpace[0]).toMatchObject({ stretches: [[1, 2, 0, 3, 4, 0]] });
  });

  it('leaves out the sheet and reports clipped and external references', async () => {
    const blocks = section('BLOCKS', [0, 'BLOCK'], [5, 'X'], [2, 'SITE'], [70, 4], [1, 'C:\\secret\\site.dwg'], [0, 'ENDBLK']);
    const objects = section('OBJECTS', [0, 'SPATIAL_FILTER'], [5, 'Y']);
    const d = await read(HEADER + blocks + section('ENTITIES', [0, 'LINE'], [67, 1], [10, 0], [20, 0], [11, 1], [21, 1]) + objects + EOF);
    expect([d.modelSpace.length, d.paperSpaceCount]).toEqual([0, 1]);
    expect(issues(d).sort()).toEqual(['clip-ignored SPATIAL_FILTER 1', 'external-reference SITE 1']);
    expect(JSON.stringify(d.issues)).not.toContain('secret');
  });
});

it('reads the same drawing however the bytes arrive', async () => {
  const bytesOfFile = fixture('plan-r2000-cp949.dxf');
  const whole = flatten(await readDxf([bytesOfFile]));
  const split = flatten(await readDxf(pieces(bytesOfFile, 1)));
  expect(split.data).toEqual(whole.data);
  expect(split.texts).toEqual(whole.texts);
});

it('accepts Windows line ends', async () => {
  const text = HEADER + section('BLOCKS', ...block('B', ...line('1', 0, 0, 1, 0))) + section('ENTITIES', ...insert('2', 'B', 5, 5)) + EOF;
  expect((await read(text.replaceAll('\n', '\r\n'))).modelSpace).toEqual((await read(text)).modelSpace);
});

describe('text codes', () => {
  it.each([
    ['%%c25 %%p0.5 90%%d', 'Ø25 ±0.5 90°'],
    ['%%uTitle%%u 100%%%', 'Title 100%'],
    ['\\U+D68C\\U+C758', '회의'],
    ['%%065', 'A'],
  ])('shows TEXT %j', (raw, shown) => { expect(plainText(raw)).toBe(shown); });

  it.each([
    ['{\\fGulim|b0|i0;\\H1.5x;회의실}\\P둘째', '회의실\n둘째'],
    ['a\\~b \\S1/2; \\S3^4;', 'a b 1/2 3/4'],
    ['\\{x\\} C:\\\\P', '{x} C:\\P'],
    ['\\LUnder\\l \\A1;mid \\C1;red', 'Under mid red'],
  ])('shows MTEXT %j', (raw, shown) => { expect(plainMText(raw)).toBe(shown); });
});
