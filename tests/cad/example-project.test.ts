import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readProject, writeProject } from '../../src/cad/edits/project-file.ts';
import { matchAreas, reviewOf } from '../../src/cad/edits/review.ts';
import { openSession } from '../../src/cad/edits/session.ts';
import { spaceAreaM2 } from '../../src/core/schema/index.ts';
import { EXAMPLE_FILE, exampleFindings } from './example-project.ts';
import { FACTORY_AREAS } from './plan-builder.ts';

const committed = readFileSync(EXAMPLE_FILE, 'utf8');
const { findings } = readProject(committed);

// The page shows this file without checking it.
it('src/presets/example-project.json is a valid project and current (npm run example)', async () => {
  expect(committed).toBe(writeProject(openSession(await exampleFindings())));
});

it('has something to try in the review: open items and areas that do not match yet', () => {
  expect(new Set(reviewOf(findings.base, findings.tags, findings.notes).map((r) => r.code))).toEqual(new Set(['leak', 'shared-space', 'divided']));
  expect(matchAreas(findings.base, findings.areas).map((m) => m.f1 >= 0.9)).toEqual([false, false, false, true, true]);
});

it('has the areas computed by hand, and an English name for every space', () => {
  const { spaces, openings } = findings.base;
  expect(spaces.map((s) => s.name.ko).sort()).toEqual(Object.keys(FACTORY_AREAS).sort());
  for (const s of spaces) {
    expect(s.name.en).toBeDefined();
    // Half the wall in an open passage may count to either side.
    expect(Math.abs(spaceAreaM2(s) / FACTORY_AREAS[s.name.ko]! - 1), s.name.ko).toBeLessThan(0.005);
  }
  expect(openings.filter((o) => o.kind === 'window')).toHaveLength(7);
});
