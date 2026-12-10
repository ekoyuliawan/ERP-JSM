import { defineConfig, devices } from '@playwright/test';

// The smoke test runs against a real stack (Postgres → migrate → provision → serve with the
// embedded SPA) that CI starts beforehand; see the e2e job in .github/workflows/ci.yml.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: true,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
