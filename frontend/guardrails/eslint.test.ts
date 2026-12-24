// Proves that eslint.config.js rejects what coding-standards.md §3 forbids. Each violation
// in guardrails/fixtures is preceded by a "want: <rule>" comment; the reported guardrail findings
// must match the markers exactly, so a rule that stops firing and a rule that fires on
// allowed code both fail.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const frontendRoot = fileURLToPath(new URL('..', import.meta.url));

const guardrailRules = new Set([
  '@typescript-eslint/no-explicit-any',
  'no-restricted-syntax',
  'no-restricted-imports',
  'no-restricted-globals',
  'ui/table-scroll',
  'ui/token-values',
  'ui/named-button',
  'ui/screen-text',
  'ui/native-date',
  'ui/style-file',
  'ui/style-values',
]);

function relative(file: string): string {
  return path.relative(frontendRoot, file).split(path.sep).join('/');
}

function markers(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((text, index) => {
      const match = /^\s*(?:\/\/|\{?\/\*) want: (\S+)(?: \*\/\}?)?\s*$/.exec(text);
      return match?.[1] === undefined ? [] : [`${relative(file)}:${String(index + 2)} ${match[1]}`];
    });
}

it('ESLint menolak setiap pelanggaran di fixture dan tidak menandai kode yang diizinkan', async () => {
  const eslint = new ESLint({ cwd: frontendRoot, ignore: false });
  const results = await eslint.lintFiles(['guardrails/fixtures/src/**/*.{ts,tsx,css}']);

  const fatal = results.flatMap((r) => r.messages.filter((m) => m.fatal === true));
  expect(fatal).toEqual([]);

  const reported = results
    .flatMap((r) =>
      r.messages
        .filter((m) => m.ruleId !== null && guardrailRules.has(m.ruleId))
        .map((m) => `${relative(r.filePath)}:${String(m.line)} ${String(m.ruleId)}`),
    )
    .sort();
  const expected = results.flatMap((r) => markers(r.filePath)).sort();

  expect(expected.length).toBeGreaterThan(0);
  expect(reported).toEqual(expected);
}, 120_000);
