#!/usr/bin/env node
// SessionStart hook (.claude/settings.json): fetches origin and tells the agent where HEAD
// stands against origin/main, so a ticket branch starts from the latest main rather than
// from a stale local main (Slice 3 retro), and whether Docker runs, which every backend test
// needs (retro of #104/#106). Its stdout lands in the agent's context.
// Local main is a mirror of origin/main, and tickets live in worktrees, so nothing else ever
// moves it: a clean main with no commits of its own is fast-forwarded here, or the agent reads
// the docs and runs the hook of the last time someone pulled (retro of #151).
import { execFileSync } from 'node:child_process';

// Inside the hook's 30 s timeout in the usual case, where each step answers in well under a
// second: 15 s for the fetch, 8 s for the fast-forward, 3 s for each local read.
const timeouts = { fetch: 15_000, merge: 8_000 };
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', timeout: timeouts[args[0]] ?? 3_000 }).trim();

let fetched = true;
try {
  git('fetch', '--quiet', 'origin', 'main');
} catch {
  fetched = false;
}

try {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const divergence = () => git('rev-list', '--left-right', '--count', 'origin/main...HEAD').split(/\s+/).map(Number);
  let [behind, ahead] = divergence();
  // --ff-only never makes a merge commit and refuses rather than overwrite a change; the clean
  // tree check keeps it from ever moving files under uncommitted work.
  let advanced = 0;
  if (branch === 'main' && behind > 0 && ahead === 0 && git('status', '--porcelain', '--untracked-files=no') === '') {
    try {
      git('merge', '--ff-only', '--quiet', 'origin/main');
      advanced = behind;
      [behind, ahead] = divergence();
    } catch {
      // Left behind; the message below says so.
    }
  }
  const head = git('rev-parse', '--short', 'HEAD');
  const main = git('rev-parse', '--short', 'origin/main');
  const lines = [`Git: ${branch} @ ${head}; origin/main @ ${main}${fetched ? '' : ' (fetch gagal, mungkin basi)'}.`];
  if (advanced > 0) {
    lines.push(`main dimajukan ${advanced} commit ke origin/main (git merge --ff-only), jadi docs dan skrip di folder ini terbaru.`);
  }
  if (behind > 0 && ahead === 0 && branch === 'main') {
    lines.push(`main tertinggal ${behind} commit dari origin/main dan tidak bisa dimajukan otomatis (ada perubahan belum di-commit?). Setelah bersih: git merge --ff-only origin/main`);
  } else if (behind > 0 && ahead === 0) {
    const branchOff = process.env.CLAUDE_CODE_REMOTE === 'true'
      ? 'Cabang tiket baru: git checkout -b <cabang> origin/main'
      : 'Cabang tiket baru, di worktree sendiri: git worktree add ../ERP-JSM-<N> -b <cabang> origin/main';
    lines.push(`HEAD tertinggal ${behind} commit dari origin/main. ${branchOff}`);
  } else if (behind > 0) {
    lines.push(`Cabang ini ${ahead} commit di depan dan ${behind} commit di belakang origin/main.`);
  }
  console.log(lines.join('\n'));
} catch (error) {
  console.log(`Git: posisi terhadap origin/main tidak terbaca (${error instanceof Error ? error.message.split('\n')[0] : error}).`);
}

// CI runs on main after each merge, when the thread that merged has already ended: main was red twice
// in the Pembelian Slice and nobody knew until its retro. Silent where gh is missing or signed out.
try {
  const runs = execFileSync(
    'gh',
    [
      'api',
      'repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&per_page=5',
      '--jq',
      '.workflow_runs[] | select(.conclusion == "failure") | "\\(.id) (\\(.created_at), \\(.display_title))"',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000 },
  ).trim();
  for (const run of runs === '' ? [] : runs.split('\n')) {
    console.log(
      `CI main MERAH: run ${run}. Bila belum ada issue (terbuka atau tertutup) untuk tes yang gagal di sana, buat satu berlabel bug dan needs-triage, lalu lanjutkan tiketmu.`,
    );
  }
} catch {
  // Only a notice.
}

// The formatting hook in .githooks (its header says why). The setting lives in the shared
// repository config, so every worktree made from this checkout gets it.
try {
  if (git('config', '--default', '', 'core.hooksPath') !== '.githooks') {
    git('config', 'core.hooksPath', '.githooks');
    console.log('Git: core.hooksPath = .githooks (format berkas staged sebelum commit).');
  }
} catch {
  // Unset hooks only cost a verify run on a format miss; never block the session for it.
}

// Within the hook's timeout after the fetch: `docker info` answers in well under a second when
// the daemon runs, and fails at once when it does not.
try {
  execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore', timeout: 8_000 });
  console.log('Docker: berjalan.');
} catch {
  console.log('Docker: tidak berjalan. Tes backend butuh Docker (testcontainers): nyalakan Docker Desktop sebelum go test.');
}
