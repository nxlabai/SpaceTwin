import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { floorPlanSchema, spaceAreaM2 } from '../../src/core/schema/index.ts';
import { EXAMPLE_FILE, examplePlan } from './example-plan.ts';
import { FACTORY_AREAS } from './plan-builder.ts';

const committed: unknown = JSON.parse(readFileSync(EXAMPLE_FILE, 'utf8'));

// The page shows this file without checking it.
it('src/presets/example-plan.json is a valid plan and current (npm run example)', async () => {
  expect(floorPlanSchema.parse(committed)).toEqual(committed);
  expect(committed).toEqual(JSON.parse(JSON.stringify(await examplePlan())));
});

it('has the areas computed by hand, and an English name for every space', () => {
  const { spaces, openings } = floorPlanSchema.parse(committed);
  expect(spaces.map((s) => s.name.ko).sort()).toEqual(Object.keys(FACTORY_AREAS).sort());
  for (const s of spaces) {
    expect(s.name.en).toBeDefined();
    // Half the wall in an open passage may count to either side.
    expect(Math.abs(spaceAreaM2(s) / FACTORY_AREAS[s.name.ko]! - 1), s.name.ko).toBeLessThan(0.005);
  }
  expect(openings.filter((o) => o.kind === 'window')).toHaveLength(7);
});
