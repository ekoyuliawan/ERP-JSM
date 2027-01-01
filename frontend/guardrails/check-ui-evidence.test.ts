// Proves the UI evidence gate in CI (scripts/check-ui-evidence.mjs): a pull request that changes
// a look fails unless its body says under "Uji tampilan" what sweep, break-ui and Tinjauan
// Tampilan found. The bodies of #703, #708, #738 and #739 are cut from the real pull requests.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/check-ui-evidence.mjs', import.meta.url));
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

// A feature branch on an empty main, with the given files changed.
function branchChanging(...files: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-ui-evidence-'));
  repos.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'gate@test.invalid');
  git(dir, 'config', 'user.name', 'gate');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'base');
  git(dir, 'switch', '-q', '-c', 'feature');
  for (const file of files) write(dir, file, 'x\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'change');
  return dir;
}

function gate(dir: string, body: string) {
  const run = spawnSync(process.execPath, [script, 'main'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PR_BODY: body },
  });
  return { status: run.status, output: run.stdout + run.stderr };
}

const page = 'frontend/src/pages/InvoicePage.tsx';
const image = 'frontend/e2e/reference-images/daftar-chromium-linux.png';

const filled = {
  sweep: '- **sweep**: tidak ada temuan.',
  breakUi: '- **break-ui**: nama 100 huruf tetap utuh.',
  review: '- **Tinjauan Tampilan**: satu peninjau, tidak ada P0 atau P1.',
};
const section = (...lines: string[]) => ['## Uji tampilan', '', ...lines].join('\n');
const complete = section(filled.sweep, filled.breakUi, filled.review);

it.each([
  ['halaman', page],
  ['komponen bersama', 'frontend/src/components/ListTable.tsx'],
  ['CSS', 'frontend/src/components/ListBar.module.css'],
  ['tema', 'frontend/src/theme.ts'],
  ['gambar acuan saja', image],
])('menolak PR yang mengubah %s tanpa bagian Uji tampilan', (_, file) => {
  const result = gate(branchChanging(file), '## Summary\n\nsweep, break-ui, Tinjauan Tampilan.');
  expect(result.status).toBe(1);
  expect(result.output).toContain(file);
});

it.each([
  ['sweep', section(filled.breakUi, filled.review)],
  ['break-ui', section(filled.sweep, filled.review)],
  ['Tinjauan Tampilan', section(filled.sweep, filled.breakUi)],
])('menolak bagian tanpa langkah %s', (step, body) => {
  const result = gate(branchChanging(page), body);
  expect(result.status).toBe(1);
  expect(result.output).toContain(`"${step}"`);
});

it.each([
  ['tanpa apa pun', '**break-ui**'],
  ['hanya daftar alamat', '- **break-ui** (`sales/invoices`):'],
  ['hanya komentar templat', '- **break-ui**: <!-- isi di sini -->'],
  ['tidak dijalankan tanpa alasan', '- **break-ui**: Tidak dijalankan.'],
  ['dilewati karena hanya teks', '- **break-ui**: Tidak dijalankan: hanya teks yang berubah.'],
])('menolak judul langkah %s', (_, line) => {
  const result = gate(branchChanging(page), section(filled.sweep, line, filled.review));
  expect(result.status).toBe(1);
  expect(result.output).toContain('"break-ui"');
});

it('tidak menghitung langkah yang ditulis di luar bagiannya', () => {
  const body = `${section(filled.sweep, filled.review)}\n\n## Temuan tidak diperbaiki\n\n${filled.breakUi}`;
  expect(gate(branchChanging(page), body).status).toBe(1);
});

it('meloloskan bagian yang lengkap, juga dengan akhir baris dari GitHub', () => {
  const dir = branchChanging(page, image);
  expect(gate(dir, complete).status).toBe(0);
  expect(gate(dir, complete.replaceAll('\n', '\r\n')).status).toBe(0);
});

it('menerima "Tidak dijalankan" beralasan hanya bila gambar acuan tidak berubah', () => {
  const skipped = section(
    filled.sweep,
    '- **break-ui**: Tidak dijalankan: tidak ada yang berubah rupa.',
    filled.review,
  );
  expect(gate(branchChanging(page), skipped).status).toBe(0);

  const result = gate(branchChanging(page, image), skipped);
  expect(result.status).toBe(1);
  expect(result.output).toContain('"break-ui"');
});

it.each([
  ['backend', 'backend/internal/modules/sales/invoices.go'],
  ['tes halaman', 'frontend/src/pages/InvoicePage.test.tsx'],
  ['gambar menu', 'frontend/e2e/reference-images/menu-chromium-linux.png'],
])('meloloskan PR yang hanya mengubah %s tanpa bagian itu', (_, file) => {
  expect(gate(branchChanging(file), '').status).toBe(0);
});

// #703 changed two pages and named none of the three.
it('menolak badan PR 703', () => {
  const body = '## Summary\n\nLarangan pengaju.\n\n## Evidence\n\n- **Hijau**: tes persetujuan.\n';
  expect(gate(branchChanging(page), body).status).toBe(1);
});

it('meloloskan badan PR 708', () => {
  const body = `## Uji tampilan

- **sweep** (\`withholding-certificates\`, \`cash-bank/transfers\`, \`purchasing/deposits\`): ketiga cacat tidak dilaporkan.
- **break-ui**: tidak ada gambar acuan yang ditambah atau digambar ulang; data ekstrem untuk ketiga baris diuji langsung.
- **Tinjauan Tampilan** (satu peninjau, sekaligus kode): tidak ada P0 atau P1.

## Temuan tidak diperbaiki
`;
  expect(gate(branchChanging(page), body).status).toBe(0);
});

// #738 writes each name on a line of its own, its results in the list under it.
it('meloloskan badan PR 738', () => {
  const body = `## Uji tampilan

**sweep**
- Sapuan penuh menemukan 2 temuan baru. Keduanya diperbaiki.

**break-ui**
- Nama 100 huruf tanpa spasi, 13 digit, dan baris penuh: tidak ada yang rusak.

**Tinjauan Tampilan** (satu peninjau subagent; 66 tangkapan layar)
- P0 tidak ada.
`;
  expect(gate(branchChanging(page, image), body).status).toBe(0);
});

it('menolak badan PR 739', () => {
  const body = `## Uji tampilan

Tidak ada tata letak yang berubah. Potret keadaan ditolak untuk ketiga form dibuka.

Tinjauan (satu peninjau subagent): tidak ada P0/P1.
`;
  const result = gate(branchChanging(page), body);
  expect(result.status).toBe(1);
  expect(result.output).toContain('"sweep"');
  expect(result.output).toContain('"break-ui"');
  expect(result.output).toContain('"Tinjauan Tampilan"');
});
