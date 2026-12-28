import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { statePath } from './global-setup';
import { adminApi, browserFor, get, newAccount, post, type Account, type Device } from './support/seed';

const PNG = readFileSync(resolve(process.cwd(), '../mobile/.maestro/assets/verification-document.png'));

/** The explorer's image, uploaded the way the composer does (initiate → presigned PUT → complete). */
async function uploadImage(account: Account): Promise<string> {
  const started = await post<{ media: { id: string }; upload: { url: string; headers: Record<string, string> } }>(account.api, '/v1/media/uploads', {
    purpose: 'post',
    contentType: 'image/png',
    sizeBytes: PNG.length,
  });
  const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: PNG });
  expect(put.ok, `PUT ${put.status}`).toBe(true);
  await post(account.api, `/v1/media/${started.media.id}/complete`);
  return started.media.id;
}

/** Opens a case from the AD09 queue, paging with "Load more" because the shared e2e database keeps older cases. */
async function openFromQueue(admin: Page, caseId: string) {
  const link = admin.locator(`a[href$="/admin/moderation/${caseId}"]`);
  // The queue grows with every run (stories, avatars and post images all land in it); page until the case
  // is listed. A click can race the list re-rendering after the previous page, so a detached button is retried.
  for (let i = 0; i < 60 && !(await link.isVisible()); i++) {
    const more = admin.getByRole('button', { name: /load more/i });
    if (await more.isVisible()) await more.click({ timeout: 5_000 }).catch(() => undefined);
    else await admin.waitForTimeout(500);
  }
  // AD09 lists it; open it by its link's URL, since "Load more" can still be reflowing the list.
  await expect(link).toBeVisible();
  await admin.goto((await link.getAttribute('href'))!);
  await admin.waitForURL(new RegExp(`/admin/moderation/${caseId}$`));
}

/**
 * J6: media stays private until moderated. An explorer's post image waits in review; the admin
 * rejects it in AD10 with a reason; the explorer opens the `moderation.decided` notification, sees
 * "Rejected" in E29 and appeals once; the appeal shows in AD09 under Appeals and the admin approves
 * it. Only then can another person see the image.
 */
test.describe('J6: moderation and appeal', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.setTimeout(180_000);

  test('reject, notification, appeal, approve on appeal, then visible to others', async ({ browser, viewport, isMobile, hasTouch, userAgent, deviceScaleFactor }) => {
    const device: Device = { viewport, isMobile, hasTouch, userAgent, deviceScaleFactor };
    const explorer = await newAccount('explorer', 'J6 Potter');
    const mediaId = await uploadImage(explorer);
    const postId = (await post<{ id: string }>(explorer.api, '/v1/posts', { body: 'My first glaze test.', visibility: 'public', mediaIds: [mediaId] })).id;
    const viewer = await newAccount('explorer', 'J6 Viewer');
    const seen = () => get<{ media: { mediaId: string; url: string | null }[] }>(viewer.api, `/v1/posts/${postId}`).then((p) => p.media.find((x) => x.mediaId === mediaId)?.url ?? null);
    expect(await seen()).toBeNull();

    const admin = await adminApi();
    // The shared e2e database keeps every run's open cases (oldest first), so follow the cursor.
    const caseFor = async (kind: 'initial' | 'appeal') => {
      let cursor: string | null = null;
      for (let i = 0; i < 50; i++) {
        const page: { data: { id: string; media: { id: string } }[]; page: { hasMore: boolean; nextCursor: string | null } } = await get(
          admin,
          `/v1/admin/moderation-cases?kind=${kind}&status=open&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        const found = page.data.find((c) => c.media.id === mediaId);
        if (found || !page.page.hasMore || !page.page.nextCursor) return found;
        cursor = page.page.nextCursor;
      }
      return undefined;
    };
    await expect.poll(async () => (await caseFor('initial'))?.id).toBeTruthy();
    const initialId = (await caseFor('initial'))!.id;

    // --- AD09 → AD10: the admin rejects with a reason -----------------------------------------------------
    const adminCtx = await browser.newContext({ ...device, storageState: statePath('admin'), locale: 'en-US' });
    const ad = await adminCtx.newPage();
    await ad.goto('/en/admin/moderation');
    await openFromQueue(ad, initialId);
    await expect(ad.getByTestId('moderation-preview')).toBeVisible();
    await ad.getByTestId('moderation-reject').click();
    const dialog = ad.getByRole('alertdialog');
    await dialog.getByRole('textbox').fill('The image is unrelated to the activity.');
    await dialog.getByRole('button', { name: 'Reject' }).click();
    await ad.waitForURL(/\/en\/admin\/moderation$/);

    // --- E29 via the notification: rejected, appeal once ---------------------------------------------------
    const ctx = await browserFor(browser, device, explorer);
    const page = await ctx.newPage();
    await page.goto('/en/notifications');
    await page.getByTestId('notification-moderation.decided').first().click();
    await page.waitForURL(new RegExp(`/en/media/${mediaId}$`));
    await expect(page.getByTestId('media-status')).toHaveText('Rejected');
    await page.getByLabel('Why should it be approved?').fill('It is my own pottery from the session.');
    await page.getByTestId('appeal-send').click();
    await expect(page.getByTestId('appeal-open')).toBeVisible();
    await expect(page.getByTestId('appeal-form')).toHaveCount(0);
    expect(await seen()).toBeNull();

    // --- AD09 (Appeals) → AD10: the appeal is approved ----------------------------------------------------
    await expect.poll(async () => (await caseFor('appeal'))?.id).toBeTruthy();
    const appealId = (await caseFor('appeal'))!.id;
    await ad.goto('/en/admin/moderation');
    await ad.getByRole('tab', { name: 'Appeals' }).click();
    await ad.waitForURL(/kind=appeal/);
    await openFromQueue(ad, appealId);
    await expect(ad.getByText('It is my own pottery from the session.')).toBeVisible();
    await ad.getByTestId('moderation-approve').click();
    await ad.waitForURL(/\/en\/admin\/moderation$/);

    await page.reload();
    await expect(page.getByTestId('media-status')).toHaveText('Approved');
    await expect.poll(seen).toBeTruthy();

    await admin.dispose();
    await Promise.all([ctx.close(), adminCtx.close()]);
  });
});
