import { defineConfig, devices } from '@playwright/test';

/**
 * Web end-to-end tests against the real local API (no mocks).
 *
 * Prerequisites (docs/LOCAL_DEVELOPMENT.md §Frontend):
 * - API on E2E_API_URL (default http://localhost:3002) with `http://localhost:3000` in CORS_ORIGINS.
 * - Test accounts web-e2e-{explorer,club,admin}@example.com with the password in E2E_PASSWORD.
 *
 * The app is served from a production build on port 3000 (the API's allowed origin), with the
 * development gallery enabled for the visual checks.
 */
const apiUrl = process.env.E2E_API_URL ?? 'http://localhost:3002';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
    { name: 'chromium-mobile', use: { ...devices['Pixel 7'] } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 860 } } },
  ],
  webServer: {
    command: 'pnpm build && pnpm start --port 3000',
    url: 'http://localhost:3000/en/sign-in',
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: { NEXT_PUBLIC_API_URL: apiUrl, NEXT_PUBLIC_DEV_GALLERY: 'true' },
  },
});
