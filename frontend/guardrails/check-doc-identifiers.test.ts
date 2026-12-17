// Proves the doc drift check (scripts/check-doc-identifiers.mjs): a code name a doc writes in
// backticks must still be in the code, unless its line marks it as history.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/check-doc-identifiers.mjs', import.meta.url));
const roots: string[] = [];

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

// A tree whose code holds finance.PostDocument, a TypeScript renderApp and the OpenAPI schema
// DocumentTrail, with doc as its one ADR.
function check(doc: string): { status: number | null; output: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-doc-identifiers-'));
  roots.push(dir);
  write(
    dir,
    'backend/internal/modules/finance/lifecycle.go',
    'package finance\n\nfunc (s *service) PostDocument() {}\n',
  );
  write(
    dir,
    'frontend/src/test/render.tsx',
    'export function renderApp() {}\nexport const SourceDocumentRegistry = 1;\n',
  );
  write(
    dir,
    'api/openapi.yaml',
    'components:\n  schemas:\n    DocumentTrail:\n      type: object\n',
  );
  write(dir, 'docs/adr/0001-x.md', doc);
  const run = spawnSync('node', [script, dir], { encoding: 'utf8' });
  return { status: run.status, output: run.stdout + run.stderr };
}

it('passes names the code still holds, in Go, TypeScript or the API contract', () => {
  const run = check(
    'Siklus memanggil `PostDocument` dan `finance.PostDocument`; frontend `SourceDocumentRegistry`; API `DocumentTrail`.\n',
  );
  expect(run.output).toBe('');
  expect(run.status).toBe(0);
});

it('fails a name the code no longer holds, bare or qualified, naming file and line', () => {
  const run = check(
    'Baris satu.\nDokumen memanggil `PostJournal` lewat `finance.PostingEngine`.\n',
  );
  expect(run.status).toBe(1);
  expect(run.output).toContain('docs/adr/0001-x.md:2 PostJournal');
  expect(run.output).toContain('docs/adr/0001-x.md:2 finance.PostingEngine');
});

it('passes a removed name on a line marked as history', () => {
  const run = check('`PendingDocumentCounter` sudah dihapus. <!-- doc-identifiers: historis -->\n');
  expect(run.status).toBe(0);
});

it('leaves what is not a code name alone: product names, SQL, constants, versions', () => {
  const run = check(
    '`TypeScript` terbaru, `FOR UPDATE`, `AR_TRADE`, `Vite 8`, `pgx.Tx`, `fin_accounts`.\n',
  );
  expect(run.output).toBe('');
  expect(run.status).toBe(0);
});
