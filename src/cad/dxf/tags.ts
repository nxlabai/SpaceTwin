import { CadError } from '../issues.ts';

const CODE_PAGES: Readonly<Record<string, string>> = {
  ANSI_874: 'windows-874', ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5',
  ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_1252: 'windows-1252', ANSI_1253: 'windows-1253',
  ANSI_1254: 'windows-1254', ANSI_1255: 'windows-1255', ANSI_1256: 'windows-1256', ANSI_1257: 'windows-1257', ANSI_1258: 'windows-1258',
};

export interface TextEncoding {
  readonly encoding: string;
  /** Code page named in the file, or null. */
  readonly codePage: string | null;
  readonly known: boolean;
}

/** Reads the encoding from the start of the file. AutoCAD 2007 and later always write UTF-8. */
export const findEncoding = (head: string): TextEncoding => {
  const variable = (name: string) => new RegExp(`\\${name}\\s*\\r?\\n[^\\n]*\\n([^\\r\\n]*)`).exec(head)?.[1]?.trim();
  const version = variable('$ACADVER');
  const codePage = variable('$DWGCODEPAGE')?.toUpperCase() ?? null;
  if (version && version >= 'AC1021') return { encoding: 'utf-8', codePage, known: true };
  const encoding = codePage ? CODE_PAGES[codePage] : undefined;
  return { encoding: encoding ?? 'windows-1252', codePage, known: encoding !== undefined };
};

/** Splits text that arrives in pieces into DXF tags: a group code on one line and its value on the next. */
export class TagSplitter {
  readonly #onTag: (code: number, value: string) => void;
  #rest = '';
  #code: number | null = null;
  #line = 0;

  constructor(onTag: (code: number, value: string) => void) {
    this.#onTag = onTag;
  }

  push(piece: string): void {
    const text = this.#rest + piece;
    let start = 0;
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
      this.#take(text.slice(start, text.charCodeAt(end - 1) === 13 && end > start ? end - 1 : end));
      start = end + 1;
    }
    this.#rest = text.slice(start);
  }

  end(): void {
    if (this.#rest !== '') this.#take(this.#rest);
    this.#rest = '';
  }

  #take(line: string): void {
    this.#line += 1;
    if (this.#code !== null) {
      this.#onTag(this.#code, line);
      this.#code = null;
      return;
    }
    const code = Number(line);
    if (line.trim() === '' || !Number.isInteger(code)) {
      throw new CadError('bad-group-code', `line ${String(this.#line)} should be a group code`);
    }
    this.#code = code;
  }
}
