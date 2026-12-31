// Deterministic guardrails from coding-standards.md §3. Each restriction is proven by a red
// fixture in guardrails/fixtures (see guardrails/eslint.test.ts).
import css from '@eslint/css';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { uiRules } from './guardrails/ui-rules.js';

const uiFiles = ['**/src/pages/**/*.{ts,tsx}', '**/src/components/**/*.{ts,tsx}'];
// A printed page has no viewport to scroll in.
const printedFiles = ['**/src/pages/*PrintPage.tsx', '**/src/components/Printed*.tsx'];
const apiClientFiles = ['**/src/lib/api/**/*.{ts,tsx}'];
const hookFiles = ['**/src/hooks/**/*.{ts,tsx}'];

const useApiClient =
  'Panggil API lewat typed OpenAPI client + hook react-query (coding-standards.md §3).';
const useCustomHook =
  'Effect dilarang di pages/components; pindahkan sinkronisasi eksternal ke custom hook di src/hooks (coding-standards.md §3).';
const effectHook = '/^use(Layout|Insertion)?Effect$/';

const useReadValue =
  'Nilai yang hanya dibaca memakai ReadValue (src/components): <output> bawaannya live region, jadi angka hitungan dibacakan selagi diketik (coding-standards.md §3).';
const noOutputElement = {
  selector: "JSXOpeningElement[name.name='output']",
  message: useReadValue,
};

const useConfirmButton =
  'Konfirmasi lewat ConfirmButton (src/components), yang menaruh fokus di Batal dan mengembalikannya (coding-standards.md §3).';
const useFormController =
  'Controller dan useController diambil dari src/lib/formController, yang tidak menandai isian kosong sebelum form disimpan (coding-standards.md §3).';
const useSelectInput =
  'Pilihan lewat SelectInput (src/components), yang menyebut nilai terpilihnya kepada pembaca layar (coding-standards.md §3).';
// The tests gate (scripts/check-tests.mjs) takes every file under src/test as test support,
// which needs no test of its own; production code importing it would slip past the gate.
const restrictedImports = {
  paths: [
    { name: 'axios', message: useApiClient },
    { name: 'antd', importNames: ['Popconfirm'], message: useConfirmButton },
    { name: 'antd', importNames: ['Select'], message: useSelectInput },
    {
      name: 'react-hook-form',
      importNames: ['Controller', 'useController'],
      message: useFormController,
    },
  ],
  patterns: [
    { regex: '^antd/(es|lib)/popconfirm(/|$)', message: useConfirmButton },
    { regex: '^antd/(es|lib)/select(/|$)', message: useSelectInput },
    {
      regex: '^@ant-design/icons(/|$)',
      message:
        'Ikon memakai Phosphor, per berkas: @phosphor-icons/react/dist/csr/<Nama> (coding-standards.md §3).',
    },
  ],
};
const productionImports = {
  ...restrictedImports,
  patterns: [
    ...restrictedImports.patterns,
    {
      regex: '(^|/)test(/|$)',
      message:
        'Pendukung tes (src/test) hanya boleh diimpor tes dan pendukung tes lain (coding-standards.md §1, Tes Ikut Setiap Perubahan).',
    },
  ],
};

/** What the one module that wraps a restricted AntD component may import. */
function productionImportsBut(allowed) {
  return {
    paths: productionImports.paths.filter(({ message }) => message !== allowed),
    patterns: productionImports.patterns.filter(({ message }) => message !== allowed),
  };
}

const pageImports = {
  ...productionImports,
  patterns: [
    ...productionImports.patterns,
    {
      regex: '\\.(css|scss|sass|less)(\\?.*)?$',
      message:
        'Halaman tidak punya atau memakai berkas gaya; tampilannya datang dari modul bersama di src/components (coding-standards.md §3).',
    },
  ],
};

// Every query key comes from lib/queryKeys, which also holds the cross-entity invalidation
// rules: a key written in a hook would escape them.
const useQueryKeys =
  'Ambil query key dari src/lib/queryKeys, tempat aturan invalidasi lintas entitas (coding-standards.md §3).';
const hookOnlySyntax = [
  {
    selector:
      ":matches(Property[key.name='queryKey'], CallExpression[callee.property.name=/^(get|set)QueryData$/]) > :matches(ArrayExpression, TSAsExpression, TSSatisfiesExpression)",
    message: useQueryKeys,
  },
  { selector: 'VariableDeclarator[id.name=/[qQ]ueryKey$/]', message: useQueryKeys },
];
const hookImports = {
  ...productionImports,
  patterns: [
    ...productionImports.patterns,
    {
      regex: '(^|/)lib/api/errors$',
      importNames: ['failureOf'],
      message:
        'Buka jawaban API dengan unwrap/unwrapEmpty dari src/lib/api/errors, bukan blok data/error/response sendiri (coding-standards.md §3).',
    },
  ],
};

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
  noOutputElement,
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
      'no-restricted-imports': ['error', restrictedImports],
    },
  },
  {
    files: ['**/src/**/*.{ts,tsx}'],
    ignores: ['**/src/test/**', '**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', productionImports],
    },
  },
  // The one module that asks with a Popconfirm.
  {
    files: ['**/src/components/ConfirmButton.tsx'],
    rules: { 'no-restricted-imports': ['error', productionImportsBut(useConfirmButton)] },
  },
  // The one module that wraps react-hook-form's controller.
  {
    files: ['**/src/lib/formController.ts'],
    rules: { 'no-restricted-imports': ['error', productionImportsBut(useFormController)] },
  },
  // The one module that draws AntD's Select.
  {
    files: ['**/src/components/SelectInput.tsx'],
    rules: { 'no-restricted-imports': ['error', productionImportsBut(useSelectInput)] },
  },
  {
    files: uiFiles,
    rules: {
      'no-restricted-syntax': ['error', noFetchViaGlobalObject, ...uiOnlySyntax],
    },
  },
  // The one module that draws an output.
  {
    files: ['**/src/components/ReadValue.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        noFetchViaGlobalObject,
        ...uiOnlySyntax.filter((rule) => rule !== noOutputElement),
      ],
    },
  },
  {
    files: uiFiles,
    ignores: ['**/*.test.{ts,tsx}'],
    plugins: { ui: uiRules },
    rules: {
      'ui/table-scroll': 'error',
      'ui/token-values': 'error',
      'ui/named-button': 'error',
      'ui/screen-text': 'error',
      'ui/native-date': 'error',
    },
  },
  {
    files: printedFiles,
    rules: { 'ui/table-scroll': 'off' },
  },
  {
    files: hookFiles,
    rules: {
      'no-restricted-syntax': ['error', noFetchViaGlobalObject, ...hookOnlySyntax],
      'no-restricted-imports': ['error', hookImports],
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
    files: ['**/*.css'],
    plugins: { css, ui: uiRules },
    language: 'css/css',
    rules: { 'ui/style-file': 'error' },
  },
  {
    files: ['**/src/components/**/*.module.css'],
    rules: { 'ui/style-file': 'off', 'ui/style-values': 'error' },
  },
  // What the theme says to plain elements, which no token reaches.
  {
    files: ['src/theme.css'],
    rules: { 'ui/style-file': 'off' },
  },
  {
    files: ['**/src/pages/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', pageImports],
    },
  },
  {
    files: ['eslint.config.js', 'guardrails/*.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
);
