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
      'no-restricted-imports': ['error', { patterns: ['react', 'react-dom', 'react/*', 'three', 'echarts', '**/app/**'] }],
    },
  },
  { files: ['tests/**'], rules: { '@typescript-eslint/no-non-null-assertion': 'off' } },
);
