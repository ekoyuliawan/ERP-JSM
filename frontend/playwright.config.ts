import { defineConfig, devices } from '@playwright/test';

// The smoke test runs against a real stack (Postgres → migrate → provision → serve with the
// embedded SPA) that CI starts beforehand; see the image job in .github/workflows/ci.yml. The page
// checks (pages-*.spec.ts) answer the API themselves and need only the SPA served, which CI does
// with `vite preview` in the e2e-tests job.
// A Claude Code cloud container brings its own Chromium, of another revision than this package
// expects, and draws fonts unlike the CI runner: there the checks run on that browser and leave the
// reference images to CI.
const cloud = process.env.CLAUDE_CODE_REMOTE === 'true';

export default defineConfig({
  testDir: 'e2e',
  // The NVDA tasks need Windows and their own config (playwright.nvda.config.ts).
  testIgnore: 'nvda/**',
  // The page checks hold nearly every test: without this, one file is one worker.
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  // The reference images are made on the CI runner: fonts render differently elsewhere, so only
  // Linux outside a cloud container compares against them (coding-standards.md §1, Gambar Acuan).
  ignoreSnapshots: process.platform !== 'linux' || cloud,
  reporter: [['list'], ['html', { open: 'never' }]],
  // One folder for every page check, so an image keeps its place when its test moves between files.
  snapshotPathTemplate: '{snapshotDir}/reference-images/{arg}{-projectName}{-snapshotSuffix}{ext}',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    launchOptions: cloud ? { executablePath: '/opt/pw-browsers/chromium' } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
