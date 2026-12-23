import type { Conversion } from '../cad/conversion.ts';
import type { ProfileFile } from '../cad/profile/edit.ts';
import type { Session } from '../cad/edits/session.ts';

/** What the user chose to open. */
export type Opened =
  | { readonly kind: 'project'; readonly session: Session }
  | { readonly kind: 'drawing'; readonly file: File; readonly profile: ProfileFile; readonly conversion?: Conversion };

/** Rules for a drawing that has none of its own yet. */
export const NEW_PROFILE: ProfileFile = { id: 'my-drawing', layers: [] };

export type OpenProblem = 'not-json' | 'unknown' | 'invalid' | 'bad-profile' | 'too-many' | 'is-dwg';
export class OpenError extends Error {
  readonly problem: OpenProblem;
  constructor(problem: OpenProblem, detail = '') {
    super(detail);
    this.name = 'OpenError';
    this.problem = problem;
  }
}

/** Tells the chosen files apart by what is in them. A drawing can come with its rules and the record of its conversion. */
export const openFiles = async (files: readonly File[]): Promise<Opened> => {
  const drawings: File[] = [];
  const texts: string[] = [];
  for (const file of files) {
    const head = new TextDecoder().decode(await file.slice(0, 64).arrayBuffer());
    if (/^AC10\d\d/.test(head)) throw new OpenError('is-dwg');
    if (/^\uFEFF?\s*[{[]/.test(head)) texts.push(await file.text());
    else drawings.push(file);
  }
  // The rules for data are large and only needed here.
  const [{ FileError, readProject }, { conversionSchema }, { profileFileSchema }] = await Promise.all([
    import('../cad/edits/project-file.ts'), import('../cad/conversion.ts'), import('../cad/profile/load.ts'),
  ]);
  const [file, another] = drawings;
  if (another || (!file && texts.length !== 1)) throw new OpenError('too-many');
  if (!file) {
    try {
      return { kind: 'project', session: readProject(texts[0] ?? '') };
    } catch (error) {
      if (error instanceof FileError) throw new OpenError(error.problem, error.message);
      throw error;
    }
  }
  let [profile, conversion]: [ProfileFile, Conversion | undefined] = [NEW_PROFILE, undefined];
  for (const text of texts) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new OpenError('not-json');
    }
    const record = conversionSchema.safeParse(json);
    if (record.data) {
      conversion = record.data;
      continue;
    }
    const rules = profileFileSchema.safeParse(json);
    if (!rules.data) throw new OpenError('bad-profile', rules.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 5).join('; '));
    profile = json as ProfileFile;
  }
  return { kind: 'drawing', file, profile, ...(conversion ? { conversion } : {}) };
};

/** Text of a project file. Checks the plan first and throws when it is broken. */
export const projectText = async (session: Session): Promise<string> => (await import('../cad/edits/project-file.ts')).writeProject(session);

/** Hands a text to the browser as a download. Nothing leaves the computer. */
export const download = (name: string, text: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  [link.href, link.download] = [url, name];
  link.click();
  // Some browsers read the address only after the click has been handled.
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
};
