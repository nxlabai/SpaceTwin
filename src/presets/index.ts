import type { FloorPlan } from '../core/schema/index.ts';
import example from './example-plan.json';

/** Invented factory floor, made by `npm run example`. A test parses the file with the schema, so the page need not. */
export const EXAMPLE_PLAN = example as unknown as FloorPlan;
