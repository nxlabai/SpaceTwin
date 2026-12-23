import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves this repository from /SpaceTwin/.
  base: '/SpaceTwin/',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      include: ['src/core/**', 'src/cad/**'],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
