import { test as base, expect, type Page } from '@playwright/test';

/**
 * Fails a test on any console error or uncaught page error (hydration errors included), except the
 * browser's own "Failed to load resource" line for an expected 401/404 API response.
 */
export const test = base.extend<{ consoleErrors: string[]; allowedConsole: RegExp[] }>({
  /** Console messages a test expects on purpose (for example a deliberate 404 page). */
  allowedConsole: [[], { option: true }],
  consoleErrors: [
    async ({ page, allowedConsole }, use) => {
      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        // Only expected 401/404 answers from the API itself are ignored, never missing app assets.
        const fromApi = msg.location().url.startsWith(process.env.E2E_API_URL ?? 'http://localhost:3002');
        if (fromApi && /Failed to load resource: the server responded with a status of (401|404)/.test(text)) return;
        if (allowedConsole.some((re) => re.test(text))) return;
        errors.push(text);
      });
      page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
      await use(errors);
      expect(errors, 'console errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** True when the page scrolls horizontally (a layout bug at every width). */
export async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}
