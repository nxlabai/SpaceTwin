import { writeFileSync } from 'node:fs';
import { writeProject } from '../src/cad/edits/project-file.ts';
import { openSession } from '../src/cad/edits/session.ts';
import { EXAMPLE_FILE, exampleFindings } from '../tests/cad/example-project.ts';

writeFileSync(EXAMPLE_FILE, writeProject(openSession(await exampleFindings())));
