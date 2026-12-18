#!/usr/bin/env node
// Migration number check for a branch against its base (default origin/main), run by
// scripts/verify.sh and by CI on every PR. Two branches that each add `00029_*.sql` merge
// without a git conflict, because the file names differ, and goose then runs both under one
// version (#145, #146, #147 collided twice). Fails when two migrations share a version, or when
// a migration this branch adds is not numbered above the highest one the base holds: renumber
// it after merging the base.
// Proven by frontend/guardrails/check-migrations.test.ts.
//
//   node scripts/check-migrations.mjs [base]
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'origin/main';
const dir = 'backend/db/migrations';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

const versionOf = (file) => /^(\d+)_.+\.sql$/.exec(file.slice(dir.length + 1))?.[1];

const listed = (ref) =>
  git('ls-tree', '-r', '--name-only', ref, '--', dir)
    .split('\n')
    .filter((file) => versionOf(file) !== undefined);

const head = listed('HEAD');
const onBase = new Set(listed(base));
const highestOnBase = Math.max(0, ...[...onBase].map((file) => Number(versionOf(file))));

const problems = [];

const byVersion = new Map();
for (const file of head) {
  const version = Number(versionOf(file));
  byVersion.set(version, [...(byVersion.get(version) ?? []), file]);
}
for (const [version, files] of byVersion) {
  if (files.length > 1) problems.push(`version ${version} is used by ${files.join(' and ')}`);
}

for (const file of head) {
  if (onBase.has(file)) continue;
  const version = Number(versionOf(file));
  if (version <= highestOnBase) {
    problems.push(`${file} is new but ${base} already holds version ${highestOnBase}: renumber it above that`);
  }
}

if (problems.length > 0) {
  console.error(`Migration numbers collide with ${base}:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  process.exit(1);
}
console.log(`Migration numbers are unique and above ${base}.`);
