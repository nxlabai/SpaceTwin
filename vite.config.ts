import { execFileSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Links to the documents point at the commit the page was built from, so that both always match. */
const sourceRef = (): string => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'main';
  }
};

export default defineConfig({
  define: { __SOURCE_REF__: JSON.stringify(sourceRef()) },
  // GitHub Pages serves this repository from /SpaceTwin/.
  base: '/SpaceTwin/',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      include: ['src/core/**', 'src/cad/**', 'src/scene/**'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
