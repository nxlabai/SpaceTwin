/** Problems that do not stop the import. Every dropped or approximated object is counted here. */
export type IssueCode =
  | 'truncated'
  | 'bad-number'
  | 'unsupported'
  | 'ignored'
  | 'approximated'
  | 'tilted'
  | 'clip-ignored'
  | 'external-reference'
  | 'missing-block'
  | 'cyclic-block'
  | 'too-deep'
  | 'orphan'
  | 'no-units'
  | 'no-code-page'
  | 'unknown-code-page';

export interface Issue {
  readonly code: IssueCode;
  /** Entity type, block name or other subject. */
  readonly subject: string;
  readonly count: number;
  /** Handles of the first few objects concerned. */
  readonly handles: readonly string[];
}

const MAX_HANDLES = 5;

export class IssueLog {
  readonly #entries = new Map<string, { code: IssueCode; subject: string; count: number; handles: string[] }>();

  add(code: IssueCode, subject: string, handle?: string): void {
    const key = `${code} ${subject}`;
    let entry = this.#entries.get(key);
    if (!entry) this.#entries.set(key, entry = { code, subject, count: 0, handles: [] });
    entry.count += 1;
    if (handle && entry.handles.length < MAX_HANDLES) entry.handles.push(handle);
  }

  list(): Issue[] {
    return [...this.#entries.values()].sort((a, b) => b.count - a.count);
  }
}

export type CadErrorCode = 'not-dxf' | 'is-dwg' | 'binary-dxf' | 'bad-group-code' | 'too-large' | 'cancelled';

/** A problem that stops the import. */
export class CadError extends Error {
  readonly code: CadErrorCode;

  constructor(code: CadErrorCode, message: string) {
    super(message);
    this.name = 'CadError';
    this.code = code;
  }
}
