// Deterministic guardrails from coding-standards.md §3. Each restriction is proven by a red
// fixture in guardrails/fixtures (see guardrails/eslint.test.ts).
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const uiFiles = ['**/src/pages/**/*.{ts,tsx}', '**/src/components/**/*.{ts,tsx}'];
const apiClientFiles = ['**/src/lib/api/**/*.{ts,tsx}'];

const useApiClient =
  'Panggil API lewat typed OpenAPI client + hook react-query (coding-standards.md §3).';
const useCustomHook =
  'Effect dilarang di pages/components; pindahkan sinkronisasi eksternal ke custom hook di src/hooks (coding-standards.md §3).';
const effectHook = '/^use(Layout|Insertion)?Effect$/';

const noFetchViaGlobalObject = {
  selector: "MemberExpression[object.name=/^(globalThis|window|self)$/][property.name='fetch']",
  message: useApiClient,
};

// coding-standards.md §3 forbids these only in pages/components: UI code validates external
// data via Zod/OpenAPI types and keeps external synchronisation in custom hooks.
const uiOnlySyntax = [
  {
    selector:
      "TSAsExpression:not([typeAnnotation.type='TSTypeReference'][typeAnnotation.typeName.name='const'])",
    message:
      'Type assertion `as` dilarang di pages/components; validasi lewat Zod atau tipe OpenAPI (coding-standards.md §3).',
  },
  {
    selector: 'TSTypeAssertion',
    message: 'Type assertion dilarang di pages/components (coding-standards.md §3).',
  },
  {
    selector: 'TSNonNullExpression',
    message: 'Non-null assertion `!` dilarang di pages/components (coding-standards.md §3).',
  },
  {
    selector: `ImportDeclaration[source.value='react'] > ImportSpecifier[imported.name=${effectHook}]`,
    message: useCustomHook,
  },
  {
    selector: `MemberExpression[object.name='React'][property.name=${effectHook}]`,
    message: useCustomHook,
  },
];

export default defineConfig(
  {
    ignores: [
      'dist',
      'coverage',
      'playwright-report',
      'test-results',
      'src/lib/api/schema.d.ts',
      'guardrails/fixtures/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.strictTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-globals': ['error', { name: 'fetch', message: useApiClient }],
      'no-restricted-syntax': ['error', noFetchViaGlobalObject],
      'no-restricted-imports': ['error', { paths: [{ name: 'axios', message: useApiClient }] }],
    },
  },
  {
    files: uiFiles,
    rules: {
      'no-restricted-syntax': ['error', noFetchViaGlobalObject, ...uiOnlySyntax],
    },
  },
  {
    files: apiClientFiles,
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: ['eslint.config.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
);
