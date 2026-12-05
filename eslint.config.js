import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

// Attributes whose value is shown or read aloud.
const TEXT_ATTRS =
  '/^(aria-label|aria-description|aria-placeholder|aria-roledescription|aria-valuetext|title|placeholder|alt)$/';

const SILENT_MESSAGE = 'Silent catch is forbidden (ADR 0009): rethrow, return a result or log.';
export const SILENT_CATCH = [
  // also matches blocks that only contain comments (comments are not statements)
  'CatchClause > BlockStatement[body.length=0]',
  "CallExpression[callee.property.name='catch'][arguments.length=1] > ArrowFunctionExpression[params.length=0][body.type='BlockStatement'][body.body.length=0]",
  "CallExpression[callee.property.name='catch'][arguments.length=1] > ArrowFunctionExpression[params.length=0][body.type='Identifier'][body.name='undefined']",
  "CallExpression[callee.property.name='catch'][arguments.length=1] > ArrowFunctionExpression[params.length=0][body.type='UnaryExpression'][body.operator='void']",
].map((selector) => ({ selector, message: SILENT_MESSAGE }));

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
    // ADR 0009: no silent catch. A catch must rethrow, return a result or log.
    rules: {
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-restricted-syntax': ['error', ...SILENT_CATCH],
    },
  },
  {
    // TEMPORARY (M2-B11): existing `.catch(() => undefined)` outside the B11 scope. Remove this
    // block once the sites log (B12 for the server, coordinator for packages/db).
    files: [
      'apps/server/src/start.ts',
      'apps/server/src/start.integration.test.ts',
      'packages/db/src/migrate.ts',
    ],
    rules: { 'no-restricted-syntax': 'off' },
  },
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
        ...SILENT_CATCH,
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
