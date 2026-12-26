import os from 'node:os';

import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

import { relatedTestsOnly } from './guardrails/related-tests-only.ts';

// The proxy forwards the browser's Origin unchanged, so in development the backend must run
// with ERP_APP_ORIGIN=http://localhost:5173 to accept login and other state-changing requests.
const backend = process.env.ERP_BACKEND_URL ?? 'http://localhost:8080';

// One value for every project (Vitest requires it). The default, all but one core, starved
// jsdom page tests past testTimeout on a busy 12-core machine; on a 6 GB laptop half the
// cores ran it out of memory beside the test database (99 MB left), and six page tests timed
// out in #153. So: half the cores, but no more than one worker per 1.5 GB of memory (four
// there, 437 MB left, 19 s slower); a CI runner keeps half its cores. VITEST_MAX_WORKERS
// overrides both.
const maxWorkers =
  Number(process.env.VITEST_MAX_WORKERS) ||
  Math.max(
    1,
    Math.min(Math.floor(os.availableParallelism() / 2), Math.floor(os.totalmem() / 1.5e9)),
  );

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': backend,
      '/healthz': backend,
    },
  },
  test: {
    reporters: [...configDefaults.reporters, relatedTestsOnly],
    projects: [
      {
        test: {
          name: 'app',
          maxWorkers,
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          // Above asyncUtilTimeout (setup.ts), so a page test slowed by a busy run can still
          // finish waiting for the page before the test itself times out.
          testTimeout: 15_000,
        },
      },
      {
        extends: false,
        test: {
          name: 'guardrails',
          maxWorkers,
          // Top level only: guardrails/fixtures holds lint input, test-named files included.
          include: ['guardrails/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
