import type { Findings } from '../cad/edits/session.ts';
import example from './example-project.json';

/** Invented factory floor, made by `npm run example`. A test parses the file with the schema, so the page need not. */
export const EXAMPLE = example as unknown as Findings;
