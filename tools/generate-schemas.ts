import { writeFileSync } from 'node:fs';
import { jsonSchemas } from '../src/core/schema/json-schemas.ts';

for (const [file, schema] of Object.entries(jsonSchemas())) {
  writeFileSync(new URL(`../schemas/${file}`, import.meta.url), `${JSON.stringify(schema, null, 2)}\n`);
}
