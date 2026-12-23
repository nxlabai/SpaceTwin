import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readProject, writeProject } from '../../src/cad/edits/project-file.ts';
import { matchAreas, reviewOf } from '../../src/cad/edits/review.ts';
import { openSession } from '../../src/cad/edits/session.ts';
import { floorPlanSchema, spaceAreaM2 } from '../../src/core/schema/index.ts';
import { PRESETS, presetFindings } from '../../src/presets/index.ts';
import { APARTMENT_FILE, apartmentFindings } from './apartment.ts';
import { EXAMPLE_FILE, exampleFindings } from './example-project.ts';
import { PLANT_AREAS, PLANT_SHAFT_M2 } from './plant.ts';

const committed = readFileSync(EXAMPLE_FILE, 'utf8');
const { findings } = readProject(committed);

// The page shows this file without checking it.
it('src/presets/example-project.json is a valid project and current (npm run example)', async () => {
  expect(committed).toBe(writeProject(openSession(await exampleFindings())));
});

it('has something to try in the review: open items and areas that do not match yet', () => {
  expect(new Set(reviewOf(findings.base, findings.tags, findings.notes).map((r) => r.code))).toEqual(new Set(['leak', 'shared-space', 'divided', 'unnamed-space']));
  expect(matchAreas(findings.base, findings.areas).map((m) => m.f1 >= 0.9)).toEqual([false, false, false, true, true]);
});

it('has the areas computed by hand, and an English name for every space', () => {
  const { spaces, openings } = findings.base;
  // One shaft has no name in the drawing.
  expect(spaces.filter((s) => !(s.name.ko in PLANT_AREAS))).toHaveLength(1);
  expect(spaces).toHaveLength(Object.keys(PLANT_AREAS).length + 1);
  for (const s of spaces) {
    expect(s.name.en).toBeDefined();
    // Half the wall in an open passage may count to either side.
    expect(Math.abs(spaceAreaM2(s) / (PLANT_AREAS[s.name.ko] ?? PLANT_SHAFT_M2) - 1), s.name.ko).toBeLessThan(0.005);
  }
  expect(openings.filter((o) => o.kind === 'window')).toHaveLength(13);
});

describe('the apartment', () => {
  const file = readFileSync(APARTMENT_FILE, 'utf8');
  const { base } = readProject(file).findings;

  it('is a valid project and current (npm run example)', () => {
    expect(file).toBe(writeProject(openSession(apartmentFindings())));
  });

  it('claims nothing of a real home: every value is an estimate that says so', () => {
    const values = [...base.spaces.flatMap((s) => [s.ceilingHeightM, s.floorFinish]), ...base.walls.flatMap((w) => [w.thicknessM, w.heightM]), ...base.items.map((i) => i.heightM)];
    expect(new Set(values.map((v) => v.basis))).toEqual(new Set(['assumed']));
    expect(base.source).toBeUndefined();
  });

  it('has rooms that can all be reached, with names in both languages', () => {
    // Windows down to the floor lead to the balcony.
    const passages = [...base.openings.filter((o) => o.kind !== 'window' || o.sillHeightM.value < 0.1), ...base.virtualBoundaries];
    const reached = new Set([base.spaces[0]!.id]);
    for (let size = 0; size < reached.size;) {
      size = reached.size;
      for (const { joins } of passages) if (joins.some((id) => reached.has(id))) joins.forEach((id) => reached.add(id));
    }
    expect(base.spaces.filter((s) => !reached.has(s.id)).map((s) => s.name.ko)).toEqual([]);
    expect(base.spaces.every((s) => s.name.en)).toBe(true);
  });
});

it.each(PRESETS)('the plan %s can be started from', async (preset) => {
  const { base } = await presetFindings(preset);
  expect(floorPlanSchema.safeParse(base).success).toBe(true);
  expect(base.edits).toEqual([]);
});
