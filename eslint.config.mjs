import js from '@eslint/js';
import tsdoc from 'eslint-plugin-tsdoc';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** A text written in the code, alone or as one of two. */
const TEXT = ':matches(Literal, TemplateLiteral, BinaryExpression)';
const GIVES_ERROR = ':matches(NewExpression[callee.name="DiceError"], CallExpression[callee.name="textMessage"], CallExpression[callee.property.name="fail"])';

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
    // Safeguard S70 (docs/safeguards.md): a program translates an error by its code, so none is only a text.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', { selector: `${GIVES_ERROR} > ${TEXT}, ${GIVES_ERROR} > ConditionalExpression > ${TEXT}.consequent, ${GIVES_ERROR} > ConditionalExpression > ${TEXT}.alternate`, message: 'An error needs a code of its own: add it to MessageVars, in src/messages.ts, and use message(code, values). See S70 in docs/safeguards.md.' }],
    },
  },
  {
    // `npm run check` looks at the types of the tests. The rules of ESLint that need the types stay out of them. The test of an example is a test too.
    files: ['tests/**/*.ts', 'examples/**/*.test.ts'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
