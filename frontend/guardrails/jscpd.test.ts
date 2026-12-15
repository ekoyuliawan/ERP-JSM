// Proves that the jscpd gate in `npm run lint` fails on a newly copied block and passes on
// code without one. Clones already in src are recorded in .jscpd-baseline.json; only a
// clone missing from it fails (refresh it with `npm run dup:baseline` after removing one).
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

const frontendRoot = fileURLToPath(new URL('..', import.meta.url));
const jscpd = createRequire(import.meta.url).resolve('jscpd/run-jscpd.js');

function scan(fixture: string): number | null {
  const run = spawnSync(
    process.execPath,
    [jscpd, '--config', '.jscpd.json', '--no-gitignore', `guardrails/fixtures/jscpd/${fixture}`],
    { cwd: frontendRoot, encoding: 'utf8' },
  );
  return run.status;
}

it('jscpd menolak blok yang baru disalin', () => {
  expect(scan('copied')).toBe(1);
}, 60_000);

it('jscpd meloloskan kode tanpa salinan', () => {
  expect(scan('distinct')).toBe(0);
}, 60_000);
