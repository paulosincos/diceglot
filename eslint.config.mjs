import js from '@eslint/js';
import tsdoc from 'eslint-plugin-tsdoc';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const code = [js.configs.recommended, tseslint.configs.recommendedTypeChecked];

export default defineConfig(
  globalIgnores(['dist/', 'site/', 'temp/', '**/*.mjs']),
  {
    files: ['**/*.ts'],
    extends: code,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
  },
  {
    // Safeguard S44 (docs/safeguards.md): a TSDoc comment that is badly written fails the lint, so the API documentation
    // stays readable.
    files: ['src/**/*.ts'],
    plugins: { tsdoc },
    rules: { 'tsdoc/syntax': 'error' },
  },
  {
    // No tsconfig.json has them, so here ESLint does not know the types. The test of an example is a test too.
    files: ['tests/**/*.ts', 'examples/**/*.test.ts'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
