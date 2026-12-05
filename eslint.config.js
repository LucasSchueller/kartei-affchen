import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

// Attributes whose value is shown or read aloud.
const TEXT_ATTRS =
  '/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|title|placeholder|alt)$/';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/.turbo/**', 'private/**'] },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ['**/*.js', '**/*.mjs'], ...tseslint.configs.disableTypeChecked },
  {
    files: ['apps/web/**/*.tsx', 'apps/web/**/*.ts'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': ['error', { additionalHooks: 'useLive' }],
    },
  },
  {
    // UI text must come from i18n; string literals in JSX are errors (tests excluded).
    files: ['apps/web/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    plugins: { react },
    rules: {
      'react/jsx-no-literals': [
        'error',
        { noStrings: false, allowedStrings: ['↑', '↓', '←', '→', '＋', '✎', '🗑', '⠿'] },
      ],
      // `noAttributeStrings` has no allowlist (it would flag className, type, role ...), so
      // attributes that are shown or read aloud are checked by selector instead.
      'no-restricted-syntax': [
        'error',
        ...[
          `JSXAttribute[name.name=${TEXT_ATTRS}] > Literal`,
          `JSXAttribute[name.name=${TEXT_ATTRS}] > JSXExpressionContainer > Literal`,
          `JSXAttribute[name.name=${TEXT_ATTRS}] > JSXExpressionContainer > TemplateLiteral`,
        ].map((selector) => ({
          selector,
          message: 'Visible or spoken attribute text must come from i18n (t(...)).',
        })),
      ],
    },
  },
  prettier,
);
