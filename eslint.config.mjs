import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', '**/*.mjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // tsconfig.json leaves the tests out, so there is no type information for
    // them; the syntactic rules still apply.
    files: ['tests/**/*.ts'],
    ...tseslint.configs.disableTypeChecked,
  },
);
