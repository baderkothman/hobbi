import { request } from '@playwright/test';
import { mkdirSync } from 'node:fs';

export const API = process.env.E2E_API_URL ?? 'http://localhost:3002';
export const ROLES = ['explorer', 'club', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const emailFor = (role: Role) => `web-e2e-${role}@example.com`;
export const statePath = (role: Role) => `e2e/.auth/${role}.json`;

/**
 * Signs each test account in once through the API (as the browser would: credentialed request from
 * the web origin) and saves the session cookie, so tests don't hit the login rate limit.
 * Explorer and club accounts are registered on first use; the admin must exist already
 * (`pnpm --filter api admin:create --email web-e2e-admin@example.com`).
 */
export default async function globalSetup() {
  const password = process.env.E2E_PASSWORD;
  if (!password) throw new Error('Set E2E_PASSWORD to the password of the web-e2e-* test accounts (see LOCAL_DEVELOPMENT.md).');
  mkdirSync('e2e/.auth', { recursive: true });
  const headers = { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };

  for (const role of ROLES) {
    const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: headers });
    if (role !== 'admin') {
      const reg = await ctx.post('/v1/auth/register', {
        data: { accountType: role, email: emailFor(role), password, displayName: `Web E2E ${role}`, dateOfBirth: '1990-05-01', client: 'web' },
      });
      if (reg.status() !== 201 && reg.status() !== 409) throw new Error(`register ${role}: ${reg.status()} ${await reg.text()}`);
    }
    const res = await ctx.post('/v1/auth/login', { data: { email: emailFor(role), password, client: 'web' } });
    if (res.status() !== 200) throw new Error(`login ${role}: ${res.status()} ${await res.text()}`);
    await ctx.storageState({ path: statePath(role) });
    await ctx.dispose();
  }
}
