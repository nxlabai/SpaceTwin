import { z } from 'zod';
import { idSchema, pointSchema, positive } from '../../core/schema/common.ts';
import { editSchema, floorPlanSchema } from '../../core/schema/index.ts';
import type { ReviewCode } from '../recognize/recognize.ts';
import { without } from './draft.ts';
import { REVIEW_ORDER } from './review.ts';
import { currentPlan, historyOf, openSession } from './session.ts';
import type { Findings, Session } from './session.ts';

const FORMAT = 'spacetwin-project';
const path = z.array(z.string().min(1));
const tagSchema = z.strictObject({
  number: z.string().min(1).optional(), name: z.string().min(1).optional(), nameEn: z.string().min(1).optional(),
  ceilingHeightM: z.strictObject({ value: positive, sourceRef: path.min(1) }).optional(), statedAreaM2: positive.optional(),
  at: pointSchema, sourceRef: path,
});
const noteSchema = z.strictObject({
  code: z.enum(REVIEW_ORDER as readonly [ReviewCode, ...ReviewCode[]]), at: pointSchema, target: idSchema.optional(), text: z.string().optional(), metres: z.number().optional(),
});
const areaSchema = z.strictObject({ outlineM: z.array(pointSchema).min(3), areaM2: positive, freeM2: z.number().nonnegative() });

/** Recognised plan and the changes of the user, side by side. The corrected plan follows from both. */
export const projectSchema = z.strictObject({
  format: z.literal(FORMAT),
  base: floorPlanSchema,
  tags: z.array(tagSchema),
  notes: z.array(noteSchema),
  areas: z.array(areaSchema),
  retired: z.array(z.strictObject({ id: idSchema, atM: pointSchema })),
  profile: z.json().optional(),
  edits: z.array(editSchema),
});

export type FileProblem = 'not-json' | 'unknown' | 'invalid';
export class FileError extends Error {
  readonly problem: FileProblem;
  constructor(problem: FileProblem, detail = '') {
    super(detail === '' ? problem : `${problem}: ${detail}`);
    this.name = 'FileError';
    this.problem = problem;
  }
}

/** Zod marks fields that may be missing as possibly undefined. JSON has no undefined, so this is the same data. */
const exact = <T>(value: unknown): T => value as T;

/** Throws a `FileError` when the corrected plan would break the rules for plans: better no file than a wrong one. */
export const writeProject = (session: Session): string => {
  const { base, tags, notes, areas, retired, profile } = session.findings;
  const plan = floorPlanSchema.safeParse(currentPlan(session));
  const project = projectSchema.safeParse({ format: FORMAT, base, tags, notes, areas, retired, ...(profile === undefined ? {} : { profile }), edits: historyOf(session) });
  const error = plan.error ?? project.error;
  if (error) throw new FileError('invalid', z.prettifyError(error).slice(0, 500));
  return `${JSON.stringify(project.data)}\n`;
};

/** Reads a saved project, or a plan written by `cad:recognize`. */
export const readProject = (text: string): Session => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new FileError('not-json');
  }
  if (typeof json !== 'object' || json === null) throw new FileError('unknown');
  if ('format' in json && json.format === FORMAT) {
    const { data, error } = projectSchema.safeParse(json);
    if (!data) throw new FileError('invalid', z.prettifyError(error).slice(0, 500));
    return openSession(exact<Findings>(without(data, 'format', 'edits')), data.edits);
  }
  if (!('spaces' in json) || !('walls' in json)) throw new FileError('unknown');
  const { data, error } = floorPlanSchema.safeParse(json);
  if (!data) throw new FileError('invalid', z.prettifyError(error).slice(0, 500));
  return openSession({ base: data, tags: [], notes: [], areas: [], retired: [] });
};
