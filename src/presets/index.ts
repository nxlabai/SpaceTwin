import type { Findings } from '../cad/edits/session.ts';
import { blankFindings } from './blank.ts';
import example from './example-project.json';

/** Invented factory floor, made by `npm run example`. A test parses the file with the schema, so the page need not. */
export const EXAMPLE = example as unknown as Findings;

/** Plans to start from without a drawing. */
export const PRESETS = ['factory', 'apartment', 'blank'] as const;
export type Preset = (typeof PRESETS)[number];
export const presetFindings = async (preset: Preset): Promise<Findings> => {
  if (preset === 'factory') return EXAMPLE;
  if (preset === 'blank') return blankFindings();
  return (await import('./apartment.json')).default as unknown as Findings;
};
