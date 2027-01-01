#!/usr/bin/env node
// UI evidence gate for a branch against its base (default origin/main), run by CI on every PR
// with the PR's body in PR_BODY. A branch that changes a look (a .tsx or .css under
// frontend/src/components/ or pages/, frontend/src/theme.ts, or the reference image of a page
// type) fails unless the body has a section "## Uji tampilan" naming `sweep`, `break-ui` and
// `Tinjauan Tampilan`, each at the start of its line and followed by what it found.
// "Tidak dijalankan: <alasan>" counts, except when a reference image changed or the reason is that
// only text did.
// Limit: this holds that each step is WRITTEN, not that it was done, or done well; what forces
// the doing is the sweep CI runs. A change of text only, in frontend/src/lib/, is not seen.
// Proven by frontend/guardrails/check-ui-evidence.test.ts.
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'origin/main';
const steps = ['sweep', 'break-ui', 'Tinjauan Tampilan'];

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const isLook = (file) =>
  file === 'frontend/src/theme.ts' ||
  (/^frontend\/src\/(components|pages)\/.+\.(tsx|css)$/.test(file) && !/\.test\.tsx$/.test(file));

// menu-*.png also changes when a ticket only adds an entry.
const isPageImage = (file) =>
  file.startsWith('frontend/e2e/reference-images/') && !file.includes('/menu-');

// The lines under every "Uji tampilan" heading, up to the next heading of its level or above.
function evidenceLines(body) {
  const lines = [];
  let depth = 0;
  let fenced = false;
  for (const line of body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,6})\s+(.*)/.exec(line);
    if (heading && /^Uji tampilan\b/i.test(heading[2])) depth = heading[1].length;
    else if (heading && heading[1].length <= depth) depth = 0;
    else if (depth > 0) lines.push(line);
  }
  return lines;
}

// A step's line: the name first, after any list or emphasis marks, then the end of the line,
// its closing marks, a colon or a bracket, so that a sentence that begins "Sweep penuh" is not one.
const stepLine = new RegExp(
  `^\\s*(?:(?:[-*+]|\\d+[.)]|#{1,6}|\\|)\\s+)?[*_\`]*(?:npm run )?(${steps.join('|')})` +
    '(?=\\s*(?:$|[*_`:(|]))[*_`]*(.*)$',
  'i',
);

// What is written under each step: the rest of its line, without the bracket that follows the
// name, and every line up to the next step.
function findings(lines) {
  const found = new Map();
  let step;
  for (const line of lines) {
    const match = stepLine.exec(line);
    if (match) {
      step = steps.find((name) => name.toLowerCase() === match[1].toLowerCase());
      const rest = match[2].replace(/^\s*\((?:[^()]|\([^()]*\))*\)/, '');
      found.set(step, `${found.get(step) ?? ''} ${rest}`);
    } else if (step) found.set(step, `${found.get(step)} ${line}`);
  }
  return found;
}

const words = (text) => /[\p{L}\p{N}]/u.test(text);

const mergeBase = git('merge-base', base, 'HEAD').trim();
// --no-renames lists both sides of a move; -z keeps non-ASCII paths unquoted.
const changed = git('diff', '--name-only', '-z', '--no-renames', mergeBase, 'HEAD')
  .split('\0')
  .filter(Boolean);
const images = changed.filter(isPageImage);
const looks = [...changed.filter(isLook), ...images];

if (looks.length === 0) {
  console.log('Tidak ada perubahan tampilan.');
  process.exit(0);
}

const found = findings(evidenceLines(process.env.PR_BODY ?? ''));
const problems = [];
for (const step of steps) {
  // Drops the list marks and punctuation in front, so that a skip is read from its first word.
  const text = (found.get(step) ?? '').replace(/^[^\p{L}\p{N}]+/u, '');
  const skip = /^tidak\s+(?:di)?jalankan(.*)$/iu.exec(text);
  if (!words(text)) problems.push(`"${step}" tidak ada atau tidak berisi.`);
  else if (skip && images.length > 0)
    problems.push(`"${step}" tidak boleh dilewati: PR ini mengubah gambar acuan.`);
  else if (skip && !words(skip[1])) problems.push(`"${step}" dilewati tanpa alasan.`);
  else if (skip && /\bhanya teks\b/i.test(skip[1]))
    problems.push(`"${step}" dilewati karena "hanya teks": teks yang lebih panjang pun merusak.`);
}

if (problems.length === 0) {
  console.log('Bukti uji tampilan tertulis.');
  process.exit(0);
}
console.error(
  `PR ini mengubah tampilan:\n${looks.map((file) => `  ${file}`).join('\n')}\n\n` +
    `Bagian "Uji tampilan" di badan PR belum lengkap:\n${problems.map((p) => `  ${p}`).join('\n')}\n\n` +
    'Jalankan langkahnya (docs/agents/ui-ticket.md, langkah 3), lalu tulis di badan PR:\n' +
    `  ## Uji tampilan\n${steps.map((s) => `  - **${s}**: <apa yang ditemukan dan diapakan>`).join('\n')}\n` +
    'Menyunting badan PR menjalankan pemeriksaan ini lagi.',
);
process.exit(1);
