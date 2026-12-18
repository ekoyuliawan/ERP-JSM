// Proves the migration number check (scripts/check-migrations.mjs): two migrations under one
// goose version, or a migration the branch adds at or below the highest version main holds,
// fail the branch. Git sees no conflict between `00002_a.sql` and `00002_b.sql`, so only this
// check stops them.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../scripts/check-migrations.mjs', import.meta.url));
const repos: string[] = [];

afterEach(() => {
  for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): void {
  execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
}

function migration(dir: string, name: string): void {
  const file = path.join(dir, 'backend/db/migrations', name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '-- +goose Up\nSELECT 1;\n');
}

function commit(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'change');
}

// A repo whose main holds migrations 1 and 2, with a feature branch checked out.
function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-migrations-'));
  repos.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'gate@test.invalid');
  git(dir, 'config', 'user.name', 'gate');
  migration(dir, '00001_core.sql');
  migration(dir, '00002_sales.sql');
  commit(dir);
  git(dir, 'switch', '-q', '-c', 'feature');
  return dir;
}

function check(dir: string) {
  const run = spawnSync(process.execPath, [script, 'main'], { cwd: dir, encoding: 'utf8' });
  return { status: run.status, output: run.stdout + run.stderr };
}

it('meloloskan migrasi baru yang bernomor di atas main', () => {
  const dir = repo();
  migration(dir, '00003_finance.sql');
  commit(dir);

  expect(check(dir).status).toBe(0);
});

it('menolak migrasi baru yang memakai nomor yang sudah dipakai main', () => {
  const dir = repo();
  migration(dir, '00002_finance.sql');
  commit(dir);

  const result = check(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('version 2 is used by');
  expect(result.output).toContain('00002_finance.sql');
});

it('menolak migrasi baru yang bernomor di bawah migrasi tertinggi main', () => {
  const dir = repo();
  git(dir, 'switch', '-q', 'main');
  migration(dir, '00004_inventory.sql');
  commit(dir);
  git(dir, 'switch', '-q', 'feature');
  git(dir, 'merge', '-q', 'main');
  migration(dir, '00003_finance.sql');
  commit(dir);

  const result = check(dir);
  expect(result.status).toBe(1);
  expect(result.output).toContain('00003_finance.sql is new but main already holds version 4');
});
