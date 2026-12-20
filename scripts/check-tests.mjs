#!/usr/bin/env node
// Tests gate for a branch against its base (default origin/main), run by CI on every PR.
// Fails when the branch changes production code without touching a test, deletes a test
// file, or ends with fewer live tests (skipped ones do not count). Test support (below) is
// neither production code nor a test. A reviewer who accepts the exception adds the
// `tests-reviewed` label, which CI passes as TESTS_REVIEWED=1.
// Proven by frontend/guardrails/check-tests.test.ts.
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'origin/main';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function show(ref, file) {
  try {
    return git('show', `${ref}:${file}`);
  } catch {
    return '';
  }
}

const isTest = (file) =>
  /_test\.go$/.test(file) || /\.test\.tsx?$/.test(file) || /^frontend\/e2e\/.+\.spec\.ts$/.test(file);

// Test support: code that exists only to serve tests. A Go non-test file that imports
// `testing`, and every file under the frontend test directory. Changing it needs no test, but
// it does not count as a test touched for production code changed beside it. Lint keeps the
// class honest: depguard (backend/.golangci.yml) keeps production from importing such a
// package and `testing` out of any unlisted one, and ESLint keeps src/ from importing src/test.
// Reads only import declarations (`import [name] "testing"` or one spec of an `import (...)`
// block), so a production file that merely mentions "testing" stays production.
const importsTesting = (text) =>
  [...text.matchAll(/^import\s*(?:\(([^)]*)\)|([^\n]*))/gm)].some(([, block, single]) =>
    (block ?? single)
      .split(/[\n;]/)
      .some((spec) => /^\s*(?:[\w.]+\s+)?"testing"\s*(?:\/\/.*)?$/.test(spec)),
  );
const isSupport = (file, text) =>
  file.startsWith('frontend/src/test/') ||
  (file.endsWith('.go') && !isTest(file) && importsTesting(text));

const isProductionPath = (file) =>
  !isTest(file) &&
  !file.includes('/testdata/') &&
  (/^backend\/(internal|cmd)\/.+\.go$/.test(file) ||
    /^backend\/db\/migrations\/.+\.sql$/.test(file) ||
    /^frontend\/src\/.+\.tsx?$/.test(file));

const isGenerated = (text) =>
  /Code generated .* DO NOT EDIT|auto-generated/.test(text.split('\n', 6).join('\n'));

// Live tests in one file, counted by declaration. Go: `func Test…` (not TestMain) minus an
// unconditional `t.Skip` at the top of a test body; a guarded skip stays a test. Vitest and
// Playwright: every `it`/`test` call, `.each` and `.only` included, minus each `.skip`/`.todo`
// on `it`, `test` or `describe`, so skipping a block reads as at least one test lost.
function liveTests(file, text) {
  if (file.endsWith('.go')) {
    const tests = (text.match(/^func Test(?!Main\b)\w*\(/gm) ?? []).length;
    const skipped = (text.match(/^\tt\.Skip(?:f|Now)?\(/gm) ?? []).length;
    return tests - skipped;
  }
  const calls = (text.match(/^\s*(?:it|test)\b(?:\.\w+)*\s*[(`]/gm) ?? []).length;
  const skipped = (text.match(/^\s*(?:it|test|describe)(?:\.\w+)*\.(?:skip|todo)\b/gm) ?? []).length;
  return calls - skipped;
}

const mergeBase = git('merge-base', base, 'HEAD').trim();
// -z keeps non-ASCII paths unquoted: fields are NUL-separated, a rename or copy carries two.
const fields = git('diff', '--name-status', '-z', '-M', mergeBase, 'HEAD').split('\0');
const changes = [];
for (let i = 0; i < fields.length - 1; ) {
  const status = fields[i++][0];
  const before = fields[i++];
  const after = status === 'R' || status === 'C' ? fields[i++] : before;
  changes.push({ status, before, after });
}

const problems = [];

const production = changes.filter(
  (c) => {
    if (c.status === 'D' || !isProductionPath(c.after)) return false;
    const text = show('HEAD', c.after);
    return !isGenerated(text) && !isSupport(c.after, text);
  },
);
const testsTouched = changes.some((c) => isTest(c.after) || isTest(c.before));
if (production.length > 0 && !testsTouched) {
  problems.push(
    `Kode produksi berubah tanpa satu pun tes yang ditambah atau diubah:\n${production.map((c) => `  ${c.after}`).join('\n')}`,
  );
}

const deleted = changes.filter((c) => c.status === 'D' && isTest(c.before));
if (deleted.length > 0) {
  problems.push(`File tes dihapus:\n${deleted.map((c) => `  ${c.before}`).join('\n')}`);
}

let before = 0;
let after = 0;
for (const c of changes.filter((c) => isTest(c.before) || isTest(c.after))) {
  if (c.status !== 'A') before += liveTests(c.before, show(mergeBase, c.before));
  if (c.status !== 'D') after += liveTests(c.after, show('HEAD', c.after));
}
if (after < before) {
  problems.push(`Jumlah tes aktif di file tes yang berubah berkurang: ${before} → ${after}`);
}

if (problems.length === 0) {
  console.log('Gerbang tes lolos.');
  process.exit(0);
}
const report = problems.join('\n\n');
if (process.env.TESTS_REVIEWED === '1') {
  console.log(`${report}\n\nDiloloskan oleh label tests-reviewed.`);
  process.exit(0);
}
console.error(
  `${report}\n\nTulis atau pulihkan tesnya (docs/agents/implement.md), atau minta reviewer memberi label tests-reviewed bila pengecualian ini disengaja.`,
);
process.exit(1);
