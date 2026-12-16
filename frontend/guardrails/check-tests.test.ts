// Proves the tests gate in CI (scripts/check-tests.mjs): a branch that changes production code
// without touching a test, deletes a test file, or ends with fewer live tests fails; the
// `tests-reviewed` label (TESTS_REVIEWED=1) lets a reviewed exception through. Test support
// needs no test of its own and does not stand in for one.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/check-tests.mjs', import.meta.url));
const repos: string[] = [];

afterEach(() => {
  for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

// Go source of test support: a non-test file that imports `testing`, in an import block as
// the real testdb does. `version` only makes one revision differ from another.
function testdbSource(version: string): string {
  return `package testdb\n\nimport (\n\t"context"\n\t"testing"\n)\n\nconst version = ${version}\n\nvar (\n\t_ context.Context\n\t_ testing.TB\n)\n`;
}

// A repo whose main holds one production file and one test file per side, with a feature
// branch checked out for the case to change.
function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-tests-'));
  repos.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'gate@test.invalid');
  git(dir, 'config', 'user.name', 'gate');
  write(dir, 'backend/internal/modules/sales/invoices.go', 'package sales\n\nfunc Post() {}\n');
  write(
    dir,
    'backend/internal/modules/sales/invoices_test.go',
    'package sales\n\nfunc TestPost(t *testing.T) {}\n\nfunc TestVoid(t *testing.T) {}\n',
  );
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 1;\n');
  write(
    dir,
    'frontend/src/pages/InvoicePage.test.tsx',
    "it('posts', () => {});\nit('voids', () => {});\n",
  );
  write(dir, 'backend/internal/platform/testdb/testdb.go', testdbSource('1'));
  write(dir, 'frontend/src/test/renderApp.tsx', 'export const renderApp = 1;\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'base');
  git(dir, 'switch', '-q', '-c', 'feature');
  return dir;
}

function commit(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'change');
}

function gate(dir: string, env: Record<string, string> = {}) {
  const run = spawnSync(process.execPath, [script, 'main'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, TESTS_REVIEWED: '', ...env },
  });
  return { status: run.status, output: run.stdout + run.stderr };
}

it('menolak kode produksi yang berubah tanpa tes', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('frontend/src/pages/InvoicePage.tsx');
});

it('meloloskan kode produksi yang berubah bersama tesnya', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/invoices.go',
    'package sales\n\nfunc Post() { _ = 1 }\n',
  );
  write(
    dir,
    'backend/internal/modules/sales/invoices_test.go',
    'package sales\n\nfunc TestPost(t *testing.T) {}\n\nfunc TestVoid(t *testing.T) {}\n\nfunc TestPrint(t *testing.T) {}\n',
  );
  commit(dir);

  expect(gate(dir).status).toBe(0);
});

it('menolak file tes yang dihapus', () => {
  const dir = repo();
  rmSync(path.join(dir, 'backend/internal/modules/sales/invoices_test.go'));
  write(
    dir,
    'frontend/src/pages/InvoicePage.test.tsx',
    "it('posts', () => {});\nit('voids', () => {});\nit('prints', () => {});\n",
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('backend/internal/modules/sales/invoices_test.go');
});

it('menolak jumlah tes yang berkurang atau dilewati', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  write(
    dir,
    'frontend/src/pages/InvoicePage.test.tsx',
    "it('posts', () => {});\nit.skip('voids', () => {});\n",
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('2 → 1');
});

it('meloloskan pengecualian yang sudah direview lewat label tests-reviewed', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  commit(dir);

  expect(gate(dir, { TESTS_REVIEWED: '1' }).status).toBe(0);
});

it('mengabaikan kode hasil generate dan perubahan dokumen', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/store/invoices.sql.go',
    '// Code generated by sqlc. DO NOT EDIT.\n\npackage store\n',
  );
  write(dir, 'docs/agents/workflow.md', '# Workflow\n');
  commit(dir);

  expect(gate(dir).status).toBe(0);
});

it('menolak describe.skip yang membungkus tes', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  write(
    dir,
    'frontend/src/pages/InvoicePage.test.tsx',
    "describe.skip('arsip', () => {\n  it('posts', () => {});\n  it('voids', () => {});\n});\n",
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('2 → 1');
});

it('menghitung it.each bertabel, it.each tagged, dan it.only sebagai tes', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  write(
    dir,
    'frontend/src/pages/InvoicePage.test.tsx',
    [
      "it.each([[f(1), 2]])('prints %s', () => {});",
      "it.each`a | b`('exports $a', () => {});",
      "it.only('pays', () => {});",
      '',
    ].join('\n'),
  );
  commit(dir);

  expect(gate(dir).status).toBe(0);
});

it('tidak menganggap skip bersyarat Go sebagai tes yang hilang', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/invoices.go',
    'package sales\n\nfunc Post() { _ = 1 }\n',
  );
  write(
    dir,
    'backend/internal/modules/sales/invoices_test.go',
    'package sales\n\nfunc TestPost(t *testing.T) {\n\tif testing.Short() {\n\t\tt.Skip("slow")\n\t}\n}\n\nfunc TestVoid(t *testing.T) {}\n',
  );
  commit(dir);

  expect(gate(dir).status).toBe(0);
});

it('tidak menghitung TestMain sebagai tes Go', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/invoices.go',
    'package sales\n\nfunc Post() { _ = 1 }\n',
  );
  write(
    dir,
    'backend/internal/modules/sales/invoices_test.go',
    'package sales\n\nfunc TestMain(m *testing.M) {}\n\nfunc TestPost(t *testing.T) {}\n',
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('2 → 1');
});

it('menolak t.Skip tanpa syarat di tes Go', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/invoices.go',
    'package sales\n\nfunc Post() { _ = 1 }\n',
  );
  write(
    dir,
    'backend/internal/modules/sales/invoices_test.go',
    'package sales\n\nfunc TestPost(t *testing.T) {\n\tt.Skip("later")\n}\n\nfunc TestVoid(t *testing.T) {}\n',
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('2 → 1');
});

it('meloloskan perubahan yang hanya menyentuh pendukung tes', () => {
  const dir = repo();
  write(dir, 'backend/internal/platform/testdb/testdb.go', testdbSource('3'));
  write(dir, 'frontend/src/test/renderApp.tsx', 'export const renderApp = 2;\n');
  commit(dir);

  const result = gate(dir);
  expect(result.output).toContain('Gerbang tes lolos.');
  expect(result.status).toBe(0);
});

it('tidak menganggap pendukung tes sebagai tes bagi kode produksi yang berubah', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/InvoicePage.tsx', 'export const InvoicePage = 2;\n');
  write(dir, 'backend/internal/platform/testdb/testdb.go', testdbSource('3'));
  write(dir, 'frontend/src/test/renderApp.tsx', 'export const renderApp = 2;\n');
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('Kode produksi berubah tanpa satu pun tes');
  expect(result.output).toContain('frontend/src/pages/InvoicePage.tsx');
  expect(result.output).not.toContain('testdb.go');
  expect(result.output).not.toContain('renderApp.tsx');
});

it('tetap menganggap file Go yang hanya menyebut "testing" di luar import sebagai produksi', () => {
  const dir = repo();
  write(
    dir,
    'backend/internal/modules/sales/invoices.go',
    'package sales\n\nfunc Mode() string {\n\treturn "testing"\n}\n\nconst raw = `\n"testing"\n`\n',
  );
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('backend/internal/modules/sales/invoices.go');
});

it('membaca path non-ASCII apa adanya', () => {
  const dir = repo();
  write(dir, 'frontend/src/pages/Penjualan·Faktur.tsx', 'export const x = 1;\n');
  commit(dir);

  const result = gate(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('frontend/src/pages/Penjualan·Faktur.tsx');
});
