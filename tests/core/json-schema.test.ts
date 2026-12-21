import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { jsonSchemas } from '../../src/core/schema/json-schemas.ts';

it.each(Object.entries(jsonSchemas()))('schemas/%s is current (npm run schemas)', (file, schema) => {
  const committed: unknown = JSON.parse(readFileSync(new URL(`../../schemas/${file}`, import.meta.url), 'utf8'));
  expect(committed).toEqual(schema);
});
