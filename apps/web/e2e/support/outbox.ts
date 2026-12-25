import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from '@playwright/test';

/** Written by scripts/e2e-api.mjs: password-reset and club-invitation links from the logged mail. */
const OUTBOX = resolve(process.cwd(), '../../.e2e/outbox.jsonl');

type Entry = { kind: 'password-reset' | 'club-invitation'; url: string; at: string };

/**
 * The newest link of this kind sent after `since`. Tests run one at a time (workers: 1), so the
 * newest link after an action is that action's mail.
 */
export async function mailedLink(kind: Entry['kind'], since: Date): Promise<string> {
  let url: string | undefined;
  await expect
    .poll(
      () => {
        if (!existsSync(OUTBOX)) return undefined;
        const entries = readFileSync(OUTBOX, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Entry)
          .filter((e) => e.kind === kind && new Date(e.at) >= since);
        url = entries.at(-1)?.url;
        return url;
      },
      { message: `a ${kind} link in .e2e/outbox.jsonl (start the API with scripts/e2e-api.mjs)`, timeout: 15_000 },
    )
    .toBeTruthy();
  // The API's links point at the app origin without a locale; the app adds it.
  const link = new URL(url!);
  return `${link.pathname}${link.search}`;
}
