import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The proxy forwards the browser's Origin unchanged, so in development the backend must run
// with ERP_APP_ORIGIN=http://localhost:5173 to accept login and other state-changing requests.
const backend = process.env.ERP_BACKEND_URL ?? 'http://localhost:8080';

// Half the cores, in every project (Vitest requires one value): the default, all but one,
// starved jsdom page tests past testTimeout on a busy 12-core machine.
const maxWorkers = '50%';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': backend,
      '/healthz': backend,
    },
  },
  test: {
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
