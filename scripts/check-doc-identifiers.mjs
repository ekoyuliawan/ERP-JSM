#!/usr/bin/env node
// Doc drift check, run by scripts/verify.sh: a code name a steering doc writes in backticks must
// still be in the code, so renaming or unexporting it (e.g. `PostJournal`, #104) also fixes the
// docs that send agents to it. Proven by frontend/guardrails/check-doc-identifiers.test.ts.
//
// A code name is a camel-humped word (`PostDocument`, `renderApp`), alone or after one of the
// Go packages under backend/internal (`finance.DocumentAdapter`, every segment checked). It must
// be a word of the Go, TypeScript, OpenAPI or SQL sources. A line that names something on
// purpose as gone ends with `<!-- doc-identifiers: historis -->`.
//
//   node scripts/check-doc-identifiers.mjs [root]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const historyMarker = '<!-- doc-identifiers: historis -->';
// Names that read like ours but are a product's or a library's: the React hooks are named where
// the standards ban them, so the code never holds them.
const external = new Set(['TypeScript', 'JavaScript', 'PostgreSQL', 'GitHub', 'GitLab', 'OpenAPI', 'useEffect', 'useSearchParams']);

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const sources = [
  [path.join(root, 'backend'), /\.(go|sql)$/],
  [path.join(root, 'frontend', 'src'), /\.tsx?$/],
  [path.join(root, 'api'), /\.ya?ml$/],
];
const words = new Set();
for (const [dir, pattern] of sources) {
  for (const file of walk(dir)) {
    if (!pattern.test(file)) continue;
    for (const word of readFileSync(file, 'utf8').match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) words.add(word);
  }
}

const goPackages = new Set();
for (const file of walk(path.join(root, 'backend', 'internal'))) {
  if (file.endsWith('.go')) goPackages.add(path.basename(path.dirname(file)));
}

const docs = [
  ...[...walk(path.join(root, 'docs'))].filter((f) => f.endsWith('.md')),
  ...['GLOSSARY.md', 'coding-standards.md', 'CLAUDE.md', 'AGENTS.md'].map((f) => path.join(root, f)).filter(existsSync),
];

// The code names one backtick span refers to.
function namesIn(span) {
  const qualified = span.match(/^([a-z][a-z0-9]*)((?:\.[A-Z][A-Za-z0-9]*)+)/);
  if (qualified) {
    if (!goPackages.has(qualified[1])) return [];
    return [{ written: qualified[0], segments: qualified[2].slice(1).split('.') }];
  }
  const bare = span.match(/^[A-Za-z][A-Za-z0-9]*/)?.[0];
  if (!bare || !/[a-z][A-Z]/.test(bare) || external.has(bare)) return [];
  return [{ written: bare, segments: [bare] }];
}

const problems = [];
for (const doc of docs) {
  const relative = path.relative(root, doc).split(path.sep).join('/');
  readFileSync(doc, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (line.includes(historyMarker)) return;
      for (const [, span] of line.matchAll(/`([^`\n]+)`/g)) {
        for (const name of namesIn(span)) {
          if (name.segments.some((s) => !words.has(s))) problems.push(`${relative}:${i + 1} ${name.written}`);
        }
      }
    });
}

if (problems.length > 0) {
  console.log('Doc menyebut nama kode yang sudah tidak ada (perbaiki, atau tandai baris historis dengan ' + historyMarker + '):');
  for (const p of problems) console.log(`  ${p}`);
  process.exit(1);
}
