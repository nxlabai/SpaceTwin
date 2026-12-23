import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'schemas'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { rules: { 'no-console': 'error' } },
  {
    // The model core must run in a worker, in Node and in tests, so it may not know the interface.
    files: ['src/core/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react', 'react-dom', 'react/*', 'three', 'echarts', '**/app/**', '**/cad/**'] }],
    },
  },
  {
    // Drawings are read in a worker and in Node. Only `derive` may turn a plan into a physical model later.
    files: ['src/cad/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react', 'react-dom', 'react/*', 'three', 'node:*', '**/app/**', '**/core/engine/**'] }],
    },
  },
  {
    // Turns plans into pictures for the page and for commands, so it may know neither.
    files: ['src/scene/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['react', 'react-dom', 'react/*', 'node:*', '**/app/**', '**/cad/**', '**/core/engine/**'] }] },
  },
  { files: ['tests/**'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
);
