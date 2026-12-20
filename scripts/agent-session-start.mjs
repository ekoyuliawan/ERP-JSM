#!/usr/bin/env node
// SessionStart hook (.claude/settings.json): fetches origin and tells the agent where HEAD
// stands against origin/main, so a ticket branch starts from the latest main rather than
// from a stale local main (Slice 3 retro), and whether Docker runs, which every backend test
// needs (retro of #104/#106). Its stdout lands in the agent's context.
import { execFileSync } from 'node:child_process';

// Well inside the hook's 30 s timeout: 15 s for the fetch, 3 s for each local read.
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', timeout: args[0] === 'fetch' ? 15_000 : 3_000 }).trim();

let fetched = true;
try {
  git('fetch', '--quiet', 'origin', 'main');
} catch {
  fetched = false;
}

try {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = git('rev-parse', '--short', 'HEAD');
  const main = git('rev-parse', '--short', 'origin/main');
  const [behind, ahead] = git('rev-list', '--left-right', '--count', 'origin/main...HEAD').split(/\s+/).map(Number);
  const lines = [`Git: ${branch} @ ${head}; origin/main @ ${main}${fetched ? '' : ' (fetch gagal, mungkin basi)'}.`];
  if (behind > 0 && ahead === 0) {
    lines.push(`HEAD tertinggal ${behind} commit dari origin/main. Cabang tiket baru, di worktree sendiri: git worktree add ../ERP-JSM-<N> -b <cabang> origin/main`);
  } else if (behind > 0) {
    lines.push(`Cabang ini ${ahead} commit di depan dan ${behind} commit di belakang origin/main.`);
  }
  console.log(lines.join('\n'));
} catch (error) {
  console.log(`Git: posisi terhadap origin/main tidak terbaca (${error instanceof Error ? error.message.split('\n')[0] : error}).`);
}

// Within the hook's timeout after the fetch: `docker info` answers in well under a second when
// the daemon runs, and fails at once when it does not.
try {
  execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 8_000 });
  console.log('Docker: berjalan.');
} catch {
  console.log('Docker: tidak berjalan. Tes backend butuh Docker (testcontainers): nyalakan Docker Desktop sebelum go test.');
}
