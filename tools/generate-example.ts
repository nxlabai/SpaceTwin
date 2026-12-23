import { writeFileSync } from 'node:fs';
import { EXAMPLE_FILE, examplePlan } from '../tests/cad/example-plan.ts';

writeFileSync(EXAMPLE_FILE, `${JSON.stringify(await examplePlan())}\n`);
