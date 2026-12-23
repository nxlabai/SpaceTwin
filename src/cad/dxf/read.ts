import { nameKey } from '../drawing.ts';
import type { CadBlock, CadDrawing, CadLayer, Entity } from '../drawing.ts';
import { detectFormat, metresPerUnit } from '../format.ts';
import { CadError, IssueLog } from '../issues.ts';
import type { Vec3 } from '../matrix.ts';
import { IGNORED, PARSERS, polyline } from './entities.ts';
import type { Common } from './entities.ts';
import { BadRecord, TagRecord } from './record.ts';
import { TagSplitter, findEncoding } from './tags.ts';

export interface ReadOptions {
  /** Overrides the encoding the file declares, for files that declare a wrong one. */
  readonly encoding?: string;
  readonly signal?: AbortSignal;
  readonly onProgress?: (bytesRead: number) => void;
}

const HEAD_LIMIT = 1 << 20;

interface PendingPolyline {
  readonly common: Common;
  readonly header: Parameters<typeof polyline>[0];
  readonly vertices: { at: Vec3; bulge: number; flags: number }[];
  bad: boolean;
}

/** Collects tags into records and turns the records a floor plan needs into entities. */
class Reader {
  readonly issues = new IssueLog();
  readonly layers: CadLayer[] = [];
  readonly blocks = new Map<string, CadBlock>();
  readonly modelSpace: Entity[] = [];
  readonly recordCounts = new Map<string, number>();
  paperSpaceCount = 0;
  version: string | null = null;
  units = 0;
  sawSection = false;
  sawEnd = false;

  readonly #record = new TagRecord();
  readonly #layerIndex = new Map<string, number>();
  /** Same index by the spelling in the file, because this lookup runs once per entity. */
  readonly #layerSpelling = new Map<string, number>();
  #section = '';
  #collect = false;
  /** Name of the open 102 group. Such groups hold links that a plan does not need. */
  #inGroup = false;
  /** Entities go here: the open block, or model space. */
  #target: Entity[] | null = null;
  #polyline: PendingPolyline | null = null;

  tag(code: number, value: string): void {
    if (code === 0) {
      this.#finishRecord();
      const type = value.trim();
      this.#record.reset(type);
      this.#inGroup = false;
      this.#collect = this.#wants(type);
      if (type === 'EOF') this.sawEnd = true;
      return;
    }
    if (code === 102) {
      this.#inGroup = value.trimStart().startsWith('{');
      return;
    }
    // 101 starts an embedded object that repeats codes with other meanings; 1000 and above is application data.
    if (code === 101) this.#collect = false;
    if (this.#collect && !this.#inGroup && code < 1000) this.#record.push(code, value);
  }

  /** The last record is complete only when the file ends with EOF. */
  finish(): void {
    if (!this.sawEnd) this.issues.add('truncated', this.#record.type || 'file', this.#record.handle);
    this.#finishPolyline();
  }

  #wants(type: string): boolean {
    if (type === 'SECTION') return true;
    switch (this.#section) {
      case 'TABLES': return type === 'LAYER';
      case 'BLOCKS': case 'ENTITIES': return true;
      default: return false;
    }
  }

  #finishRecord(): void {
    const record = this.#record;
    if (record.type === 'SECTION') {
      this.sawSection = true;
      this.#section = record.raw(2)?.trim() ?? '';
      if (this.#section === 'HEADER') this.#readHeader();
      this.#target = this.#section === 'ENTITIES' ? this.modelSpace : null;
      return;
    }
    if (record.type === 'ENDSEC') {
      this.#finishPolyline();
      this.#section = '';
      return;
    }
    if (this.#section === 'OBJECTS' && record.type === 'SPATIAL_FILTER') this.issues.add('clip-ignored', 'SPATIAL_FILTER');
    if (this.#section === 'TABLES' && record.type === 'LAYER') this.#guard(() => { this.#readLayer(); });
    if ((this.#section === 'BLOCKS' || this.#section === 'ENTITIES') && record.type !== '') {
      this.recordCounts.set(record.type, (this.recordCounts.get(record.type) ?? 0) + 1);
      this.#guard(() => { this.#readEntity(); });
    }
  }

  /** Drops a record that cannot be used and reports it. */
  #guard(read: () => void): void {
    try {
      read();
    } catch (error) {
      if (!(error instanceof BadRecord)) throw error;
      this.issues.add('bad-number', this.#record.type, this.#record.handle);
      if (this.#polyline && this.#record.type === 'VERTEX') this.#polyline.bad = true;
    }
  }

  #readHeader(): void {
    const { codes, values } = this.#record;
    codes.forEach((code, i) => {
      if (code !== 9) return;
      const value = values[i + 1]?.trim() ?? '';
      if (values[i]?.trim() === '$ACADVER') this.version = value;
      if (values[i]?.trim() === '$INSUNITS') this.units = Number(value);
    });
  }

  #readLayer(): void {
    const record = this.#record;
    const name = record.name(2);
    const layer: CadLayer = {
      name, frozen: (record.number(70, 0) & 1) !== 0, off: record.number(62, 7) < 0, defined: true,
    };
    const known = this.#layerIndex.get(nameKey(name));
    if (known === undefined) this.#layerIndex.set(nameKey(name), this.layers.push(layer) - 1);
    else this.layers[known] = layer;
  }

  #layerOf(record: TagRecord): number {
    const raw = record.raw(8) ?? '0';
    const cached = this.#layerSpelling.get(raw);
    if (cached !== undefined) return cached;
    const name = record.codes.includes(8) ? record.name(8) : '0';
    let index = this.#layerIndex.get(nameKey(name));
    if (index === undefined) {
      index = this.layers.push({ name, frozen: false, off: false, defined: false }) - 1;
      this.#layerIndex.set(nameKey(name), index);
    }
    this.#layerSpelling.set(raw, index);
    return index;
  }

  #readEntity(): void {
    const record = this.#record;
    const { type } = record;
    if (type === 'VERTEX') {
      if (!this.#polyline) this.issues.add('orphan', type, record.handle);
      else this.#polyline.vertices.push({ at: record.point(10), bulge: record.number(42, 0), flags: record.number(70, 0) });
      return;
    }
    this.#finishPolyline();
    if (type === 'SEQEND') return;
    if (type === 'BLOCK') {
      this.#openBlock();
      return;
    }
    if (type === 'ENDBLK') {
      this.#target = null;
      return;
    }
    if (this.#section === 'ENTITIES' && record.number(67, 0) === 1) {
      this.paperSpaceCount += 1;
      return;
    }
    if (!this.#target) {
      this.issues.add('orphan', type, record.handle);
      return;
    }
    const common: Common = { type, handle: record.handle, layer: this.#layerOf(record), hidden: record.number(60, 0) === 1 };
    if (type === 'POLYLINE') {
      const header = { flags: record.number(70, 0), elevation: record.number(30, 0), extrusion: record.point(210, [0, 0, 1]) };
      this.#polyline = { common, header, vertices: [], bad: false };
      return;
    }
    // The definition of an attribute is a template. Only constant ones are drawn, invisible ones never.
    const flags = type === 'ATTDEF' || type === 'ATTRIB' ? record.number(70, 0) : 0;
    if ((flags & 1) !== 0 || (type === 'ATTDEF' && (flags & 2) === 0)) {
      this.issues.add('ignored', type, record.handle);
      return;
    }
    const parse = PARSERS[type];
    const entity = parse?.(record, common, (code) => { this.issues.add(code, type, record.handle); });
    if (entity) this.#target.push(entity);
    else this.issues.add(IGNORED.has(type) ? 'ignored' : 'unsupported', type, record.handle);
  }

  #openBlock(): void {
    const record = this.#record;
    const name = record.name(2);
    const entities: Entity[] = [];
    this.#target = entities;
    this.blocks.set(nameKey(name), { name, base: record.point(10, [0, 0, 0]), entities });
    // The referenced file is never opened: its path comes from an untrusted file.
    if ((record.number(70, 0) & 4) !== 0) this.issues.add('external-reference', name, record.handle);
  }

  #finishPolyline(): void {
    const open = this.#polyline;
    this.#polyline = null;
    if (!open || open.bad) return;
    const entity = polyline(open.header, open.vertices, open.common);
    if (entity) this.#target?.push(entity);
    else this.issues.add('unsupported', 'POLYLINE', open.common.handle);
  }
}

const checkFormat = (head: Uint8Array): void => {
  const format = detectFormat(head);
  if (format.kind === 'dwg') throw new CadError('is-dwg', 'this is a DWG file; convert it to DXF first');
  if (format.kind === 'dxf' && format.binary) throw new CadError('binary-dxf', 'binary DXF is not supported; save as text DXF');
};

/**
 * Reads a text DXF file from byte chunks. Blocks stay unexpanded (see `flatten`).
 * Throws `CadError` when the file cannot be read at all; smaller problems are listed in `issues`.
 */
export const readDxf = async (source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, options: ReadOptions = {}): Promise<CadDrawing> => {
  const reader = new Reader();
  const splitter = new TagSplitter((code, value) => { reader.tag(code, value); });
  let decoder: TextDecoder | null = null;
  let encoding = '';
  let bytesRead = 0;
  let held: Uint8Array[] = [];
  let head = '';

  /** The encoding is known only after the header, so the first chunks wait for it. */
  const start = (): void => {
    const found = findEncoding(head);
    encoding = options.encoding ?? found.encoding;
    if (!options.encoding && !found.known) reader.issues.add(found.codePage ? 'unknown-code-page' : 'no-code-page', found.codePage ?? 'file');
    decoder = new TextDecoder(encoding);
    for (const chunk of held) splitter.push(decoder.decode(chunk, { stream: true }));
    held = [];
  };

  for await (const chunk of source) {
    if (options.signal?.aborted) throw new CadError('cancelled', 'the import was cancelled');
    if (bytesRead === 0) checkFormat(chunk);
    bytesRead += chunk.length;
    if (decoder) {
      splitter.push((decoder as TextDecoder).decode(chunk, { stream: true }));
    } else {
      held.push(chunk);
      head += new TextDecoder('windows-1252').decode(chunk);
      if (/\n\s*ENDSEC/.test(head) || head.length > HEAD_LIMIT) start();
    }
    options.onProgress?.(bytesRead);
  }
  if (!decoder) start();
  splitter.push((decoder as TextDecoder | null)?.decode() ?? '');
  splitter.end();
  reader.finish();
  if (!reader.sawSection) throw new CadError('not-dxf', 'no DXF section was found');

  const scale = metresPerUnit(reader.units);
  if (scale === null) reader.issues.add('no-units', `$INSUNITS ${String(reader.units)}`);
  return {
    version: reader.version,
    encoding,
    metresPerUnit: scale,
    layers: reader.layers,
    blocks: reader.blocks,
    modelSpace: reader.modelSpace,
    paperSpaceCount: reader.paperSpaceCount,
    recordCounts: reader.recordCounts,
    issues: reader.issues.list(),
  };
};
