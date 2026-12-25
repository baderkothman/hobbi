import { emailFor, statePath } from './global-setup';
import { expect, hasHorizontalOverflow, test } from './fixtures';

const password = process.env.E2E_PASSWORD ?? '';

test.describe('locale routing and direction', () => {
  test('redirects bare paths by Accept-Language and keeps the query string', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'ar-EG', extraHTTPHeaders: { 'accept-language': 'ar-EG,ar;q=0.9,en;q=0.5' } });
    const page = await ctx.newPage();
    await page.goto('/sign-in');
    await expect(page).toHaveURL(/\/ar\/sign-in$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('heading', { name: 'سجّل الدخول إلى هوبي' })).toBeVisible();
    const res = await page.request.get('/reset-password?token=abc', { maxRedirects: 0, headers: { 'accept-language': 'en' } });
    expect(res.status()).toBe(307);
    expect(res.headers()['location']).toMatch(/\/en\/reset-password\?token=abc$/);
    await ctx.close();
  });

  test('the language cookie wins over Accept-Language', async ({ page, context }) => {
    await context.addCookies([{ name: 'hobbi_lang', value: 'ar', url: 'http://localhost:3000' }]);
    await page.goto('/sign-in');
    await expect(page).toHaveURL(/\/ar\/sign-in$/);
  });

  test.describe('a deliberate 404', () => {
    test.use({ allowedConsole: [/status of 404 \(Not Found\)/] });
    test('unknown locales are not found', async ({ page }) => {
      const res = await page.goto('/fr/sign-in');
      expect(res?.status()).toBe(404);
    });
  });
});

test.describe('theme and material bootstrap', () => {
  test('applies saved preferences before hydration', async ({ page, context }) => {
    await context.addCookies([
      { name: 'hobbi_theme', value: 'dark', url: 'http://localhost:3000' },
      { name: 'hobbi_material', value: 'opaque', url: 'http://localhost:3000' },
    ]);
    await page.goto('/en/sign-in');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-material', 'opaque');
    // Retried: WebKit once answered with the light colour while recalculating style under load.
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(14, 26, 23)');
  });

  test('follows the OS colour scheme when set to system', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'dark' });
    const page = await ctx.newPage();
    await page.goto('/en/sign-in');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await ctx.close();
  });
});

test.describe('sign-in (A02)', () => {
  test('signed-out visitors are sent to sign-in with a return link', async ({ page }) => {
    await page.goto('/en/settings');
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Fsettings$/);
  });

  test('validates on the client before calling the API', async ({ page }) => {
    await page.goto('/en/sign-in');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter a valid email address, like name@example.com.')).toBeVisible();
  });

  test('shows the localized API error for wrong credentials', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'login is rate limited; one project covers it');
    await page.goto('/ar/sign-in');
    await page.getByLabel('البريد الإلكتروني').fill(emailFor('explorer'));
    await page.getByLabel('كلمة المرور').fill('definitely-wrong-password');
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.locator('form [role="alert"]')).toContainText('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  });

  test('an explorer signs in, lands in the explorer shell and signs out', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium-desktop', 'login is rate limited; one project covers it');
    await page.goto('/en/sign-in?next=%2Fen%2Fsettings%2Fsecurity');
    await page.getByLabel('Email').fill(emailFor('explorer'));
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/en\/settings\/security$/);
    await expect(page.getByRole('heading', { name: 'Sign-in and security' })).toBeVisible();
    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/en\/sign-in\?reason=logout$/);
    await expect(page.getByText('You signed out.')).toBeVisible();
  });
});

test.describe('role shells', () => {
  test.describe('explorer', () => {
    test.use({ storageState: statePath('explorer') });
    test('home lands on Discover; Settings shows the explorer shell without horizontal scroll', async ({ page }) => {
      await page.goto('/en/home');
      await expect(page).toHaveURL(/\/en\/discover$/);
      await page.goto('/en/settings');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await expect(page.locator('aside')).toHaveCount(0);
      // Realtime (Socket.IO with the session cookie) delivers its first event after connecting.
      await expect(page.getByTestId('realtime-status')).toHaveText('Realtime connection: Connected', { timeout: 15_000 });
      expect(await hasHorizontalOverflow(page)).toBe(false);
    });

    test('lists sessions with this device marked, and confirms before signing out others', async ({ page }) => {
      await page.goto('/en/settings/security');
      await expect(page.getByText('This device')).toBeVisible();
      const revokeOthers = page.getByRole('button', { name: 'Sign out of all other devices' });
      if (await revokeOthers.isVisible()) {
        await revokeOthers.click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
      }
    });

    test('changes language, theme and transparency, and they persist', async ({ page }) => {
      await page.goto('/en/settings');
      await page.getByRole('radio', { name: 'Dark' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await page.getByRole('switch', { name: 'Reduce transparency' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-material', 'opaque');
      await page.getByRole('radio', { name: 'العربية' }).click();
      await expect(page).toHaveURL(/\/ar\/settings$/);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('html')).toHaveAttribute('data-material', 'opaque');
      await expect(page.getByRole('heading', { name: 'الإعدادات', level: 1 })).toBeVisible();
      expect(await hasHorizontalOverflow(page)).toBe(false);
      // Restore for the other tests.
      await page.getByRole('radio', { name: 'English' }).click();
      await expect(page).toHaveURL(/\/en\/settings$/);
      await page.getByRole('radio', { name: 'Match device' }).click();
    });

    test('a session that ends while signed in opens the session-ended dialog', async ({ page, context }) => {
      await page.goto('/en/settings');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await context.clearCookies({ name: '__Host-sid' });
      await context.clearCookies({ name: 'sid' });
      await page.getByRole('link', { name: 'Sessions, password and sign-out' }).click();
      await expect(page.getByRole('alertdialog', { name: 'Session ended' })).toBeVisible();
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/en\/sign-in\?reason=expired&next=%2Fen%2Fsettings%2Fsecurity$/);
    });
  });

  test.describe('club', () => {
    test.use({ storageState: statePath('club') });
    test('a club account gets the club shell and the no-club state', async ({ page }) => {
      await page.goto('/en/settings');
      await expect(page.getByText("You don't manage a club yet")).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      expect(await hasHorizontalOverflow(page)).toBe(false);
    });
  });

  test.describe('admin', () => {
    test.use({ storageState: statePath('admin') });
    test('an admin gets the admin console shell', async ({ page }) => {
      await page.goto('/en/settings');
      await expect(page.getByRole('banner').getByText('Hobbi admin')).toBeVisible();
      expect(await hasHorizontalOverflow(page)).toBe(false);
    });
  });
});

test.describe('component gallery (X03)', () => {
  for (const locale of ['en', 'ar'] as const) {
    test(`renders every material combination in ${locale}`, async ({ page }) => {
      await page.goto(`/${locale}/dev/gallery`);
      for (const id of ['light-glass', 'dark-glass', 'light-opaque', 'dark-opaque']) {
        await expect(page.getByTestId(`swatch-${id}`)).toBeVisible();
      }
      const opaqueFill = await page
        .getByTestId('swatch-dark-opaque')
        .locator('[data-material-role="chrome"]')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(opaqueFill).toBe('rgb(21, 35, 31)');
      const glassFilter = await page
        .getByTestId('swatch-light-glass')
        .locator('[data-material-role="chrome"]')
        .evaluate((el) => getComputedStyle(el).backdropFilter || getComputedStyle(el).getPropertyValue('-webkit-backdrop-filter'));
      expect(glassFilter).toContain('blur(24px)');
      // Text inside a themed subtree uses that subtree's ink, not the page's.
      for (const [id, ink] of [['dark-glass', 'rgb(230, 241, 236)'], ['light-opaque', 'rgb(32, 56, 50)']] as const) {
        const color = await page.getByTestId(`swatch-${id}`).locator('bdi').first().evaluate((el) => getComputedStyle(el).color);
        expect(color, id).toBe(ink);
      }
      expect(await hasHorizontalOverflow(page)).toBe(false);
      await page.screenshot({ path: `test-results/gallery-${locale}-${test.info().project.name}.png`, fullPage: true });
    });
  }
});
