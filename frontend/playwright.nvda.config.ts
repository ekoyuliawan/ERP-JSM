import { withGuidepup } from '@guidepup/playwright';
import { devices } from '@playwright/test';

// The tasks of #289 with NVDA (#372). Windows only, and apart from playwright.config.ts: the NVDA
// workflow runs it, and nothing that holds a merge does. The API is answered by the tests, so the
// built SPA served by Vite is all it needs.
export default withGuidepup({
  testDir: 'e2e/nvda',
  forbidOnly: true,
  // A retry would hide how often NVDA fails, which is what this trial measures.
  retries: 0,
  // Each key waits for NVDA to finish speaking, over a second of it.
  timeout: 10 * 60 * 1000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    // A browser in Indonesian, as the staff's: in another language Chrome offers to translate the
    // application, and NVDA reads the offer out.
    locale: 'id-ID',
    launchOptions: { args: ['--lang=id'] },
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
