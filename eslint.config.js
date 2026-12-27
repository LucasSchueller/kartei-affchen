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

// ADR 0012: only packages/auth (and packages/db, which defines them) touch the auth_* tables.
export const AUTH_TABLES = [
  {
    selector: "MemberExpression[object.name='schema'][property.name=/^auth[A-Z]/]",
    message: 'The auth_* tables are private to packages/auth (ADR 0012): use the AuthService.',
  },
  {
    selector: 'ImportSpecifier[imported.name=/^auth[A-Z]/]',
    message: 'The auth_* tables are private to packages/auth (ADR 0012): use the AuthService.',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-app/**',
      'apps/mobile/android/**',
      'apps/mobile/ios/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/.turbo/**',
      'private/**',
    ],
  },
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
    files: ['apps/**/*', 'packages/**/*'],
    ignores: ['packages/auth/**', 'packages/db/**'],
    rules: { 'no-restricted-syntax': ['error', ...SILENT_CATCH, ...AUTH_TABLES] },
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
      'react/jsx-no-literals': ['error', { noStrings: false }],
      // `noAttributeStrings` has no allowlist (it would flag className, type, role ...), so
      // attributes that are shown or read aloud are checked by selector instead.
      'no-restricted-syntax': [
        'error',
        ...SILENT_CATCH,
        ...AUTH_TABLES,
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
  {
    // ADR 0010: Konva only in the lazily loaded image occlusion editor, never in the study view.
    files: ['apps/web/**/*.ts', 'apps/web/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['konva', 'konva/*', 'react-konva'],
              message: 'Konva belongs to the image occlusion editor chunk only (ADR 0010).',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/web/src/card-types/image-occlusion/IoEditor.tsx',
      'apps/web/src/card-types/image-occlusion/editor/**',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  prettier,
);
