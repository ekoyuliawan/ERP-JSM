import type { Reporter } from 'vitest/node';

// Half of the test files. Every form page together is 16.
const most = 50;

/**
 * Stops a run of the whole suite in a cloud thread before its first test: CI runs the suite on
 * the PR in six minutes, on three machines, where here it takes nine (#381 ran it five times).
 * Proven by related-tests-only.test.ts.
 */
export const relatedTestsOnly: Reporter = {
  onTestRunStart(files) {
    const { CI, CLAUDE_CODE_REMOTE, FULL_SUITE } = process.env;
    if (CLAUDE_CODE_REMOTE !== 'true' || CI || FULL_SUITE || files.length <= most) {
      return;
    }
    console.error(
      `${String(files.length)} test files: the whole suite is CI's to run. Name the files this change touches, or push and open a draft PR and let CI name the ones that fail (docs/agents/implement.md, Full suite). FULL_SUITE=1 runs it here, for a day without CI.`,
    );
    process.exit(1);
  },
};
