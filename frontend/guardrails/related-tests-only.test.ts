// Proves that a cloud thread cannot run the whole suite by habit (related-tests-only.ts).
import type { TestSpecification } from 'vitest/node';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { relatedTestsOnly } from './related-tests-only.ts';

const exit = vi.fn();

function start(files: number): void {
  void relatedTestsOnly.onTestRunStart?.(Array<TestSpecification>(files));
}

beforeEach(() => {
  exit.mockReset();
  vi.spyOn(process, 'exit').mockImplementation(exit as never);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubEnv('CLAUDE_CODE_REMOTE', 'true');
  vi.stubEnv('CI', '');
  vi.stubEnv('FULL_SUITE', '');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('stops the whole suite in a cloud thread', () => {
  start(100);
  expect(exit).toHaveBeenCalledWith(1);
});

it('lets the related files run', () => {
  start(16);
  expect(exit).not.toHaveBeenCalled();
});

it.each([
  ['in CI', 'CI', 'true'],
  ['when asked for by name', 'FULL_SUITE', '1'],
  ['on the laptop', 'CLAUDE_CODE_REMOTE', ''],
])('lets the whole suite run %s', (_, name, value) => {
  vi.stubEnv(name, value);
  start(100);
  expect(exit).not.toHaveBeenCalled();
});
