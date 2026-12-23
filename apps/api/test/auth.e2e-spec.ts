import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { AuthResponse, ProblemDetails, SessionList, TokenPair } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { truncateAll } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const PASSWORD = 'correct-horse-battery';
const ADULT_DOB = '1990-04-12';

const uniqueEmail = () => `user-${randomUUID().slice(0, 8)}@example.com`;
const problem = (res: request.Response) => ProblemDetails.parse(res.body);
const sessionCookie = (res: request.Response): string => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith('__Host-sid='));
  if (!cookie) throw new Error(`no session cookie in ${JSON.stringify(cookies)}`);
  return cookie.split(';')[0]!;
};

describe('Authentication (F4)', () => {
  let app: NestExpressApplication;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;

  const register = (overrides: Record<string, unknown> = {}) =>
    request(http)
      .post('/v1/auth/register')
      .send({ accountType: 'explorer', email: uniqueEmail(), password: PASSWORD, displayName: 'Alex', dateOfBirth: ADULT_DOB, ...overrides });

  const loginNative = async (email: string, password = PASSWORD) => {
    const res = await request(http).post('/v1/auth/login').send({ email, password, client: 'native' }).expect(200);
    return AuthResponse.parse(res.body).tokens!;
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await truncateAll(pool);
  });
  afterAll(async () => {
    await truncateAll(pool);
    await app.close();
  });

  describe('registration', () => {
    it('creates an explorer, signs the browser in with a __Host- cookie, and returns no secrets', async () => {
      const res = await register({ email: 'Mixed.Case@Example.com' }).expect(201);
      const body = AuthResponse.parse(res.body);
      expect(body.user).toMatchObject({ email: 'mixed.case@example.com', accountType: 'explorer', status: 'active' });
      expect(body.tokens).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/password|hash|dateOfBirth/i);
      const raw = ([] as string[]).concat(res.headers['set-cookie']).join(';');
      expect(raw).toMatch(/__Host-sid=.+HttpOnly.*Secure.*SameSite=Lax/);
    });

    it('creates a club account and returns native tokens', async () => {
      const res = await register({ accountType: 'club', client: 'native' }).expect(201);
      const body = AuthResponse.parse(res.body);
      expect(body.user.accountType).toBe('club');
      expect(TokenPair.parse(body.tokens).tokenType).toBe('Bearer');
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('refuses under-18 sign-ups and stores nothing (BR-ACC-2)', async () => {
      const email = uniqueEmail();
      const eighteenYearsAgoTomorrow = new Date();
      eighteenYearsAgoTomorrow.setUTCFullYear(eighteenYearsAgoTomorrow.getUTCFullYear() - 18);
      eighteenYearsAgoTomorrow.setUTCDate(eighteenYearsAgoTomorrow.getUTCDate() + 1);
      const res = await register({ email, dateOfBirth: eighteenYearsAgoTomorrow.toISOString().slice(0, 10) }).expect(422);
      expect(problem(res).code).toBe('AGE_REQUIREMENT_NOT_MET');
      const { rowCount } = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
      expect(rowCount).toBe(0);
    });

    it('rejects duplicate emails case-insensitively (409 EMAIL_TAKEN)', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const res = await register({ email: email.toUpperCase() }).expect(409);
      expect(problem(res).code).toBe('EMAIL_TAKEN');
    });

    it('rejects admin sign-up and unknown fields with field-level errors', async () => {
      const res = await register({ accountType: 'admin', role: 'admin' }).expect(400);
      const body = problem(res);
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.errors?.map((e) => e.path)).toEqual(expect.arrayContaining(['body.accountType']));
    });
  });

  describe('sign-in', () => {
    let email: string;
    beforeAll(async () => {
      email = uniqueEmail();
      await register({ email }).expect(201);
    });

    it('answers wrong passwords and unknown emails identically', async () => {
      const wrong = await request(http).post('/v1/auth/login').send({ email, password: 'wrong-password!' }).expect(401);
      const unknown = await request(http).post('/v1/auth/login').send({ email: uniqueEmail(), password: PASSWORD }).expect(401);
      expect(problem(wrong).code).toBe('INVALID_CREDENTIALS');
      expect({ ...problem(wrong), requestId: undefined }).toEqual({ ...problem(unknown), requestId: undefined });
    });

    it('requires credentials for protected routes (401)', async () => {
      const res = await request(http).get('/v1/auth/sessions').expect(401);
      expect(problem(res).code).toBe('UNAUTHENTICATED');
    });

    it('web: cookie session works and lists itself as current', async () => {
      const login = await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }).expect(200);
      const cookie = sessionCookie(login);
      const res = await request(http).get('/v1/auth/sessions').set('Cookie', cookie).expect(200);
      const current = SessionList.parse(res.body).data.filter((s) => s.current);
      expect(current).toHaveLength(1);
      expect(current[0]).toMatchObject({ kind: 'web' });
    });

    it('web: rejects cookie requests from untrusted origins, accepts the web app origin (CSRF)', async () => {
      const cookie = sessionCookie(await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }));
      const evil = await request(http)
        .post('/v1/auth/sessions/revoke-others')
        .set('Cookie', cookie)
        .set('Origin', 'https://evil.example')
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);
      expect(problem(evil).code).toBe('CSRF_REJECTED');
      await request(http)
        .post('/v1/auth/sessions/revoke-others')
        .set('Cookie', cookie)
        .set('Origin', 'http://localhost:3000')
        .set('Sec-Fetch-Site', 'same-site')
        .expect(204);
    });

    it('native: bearer works, refresh rotates, and reuse revokes the whole sign-in', async () => {
      const first = await loginNative(email);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${first.accessToken}`).expect(200);

      const rotated = TokenPair.parse(
        (await request(http).post('/v1/auth/token/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body,
      );
      expect(rotated.refreshToken).not.toBe(first.refreshToken);

      const reuse = await request(http).post('/v1/auth/token/refresh').send({ refreshToken: first.refreshToken }).expect(401);
      expect(problem(reuse).code).toBe('REFRESH_TOKEN_INVALID');
      // The family is gone: the successor and its access token stop working at once.
      await request(http).post('/v1/auth/token/refresh').send({ refreshToken: rotated.refreshToken }).expect(401);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${rotated.accessToken}`).expect(401);
    });
  });

  describe('session management', () => {
    it('revoking a native session cuts off its access token immediately', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const web = sessionCookie(await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }));
      const phone = await loginNative(email);

      const list = SessionList.parse((await request(http).get('/v1/auth/sessions').set('Cookie', web)).body).data;
      const native = list.find((s) => s.kind === 'native')!;
      expect(native.current).toBe(false);
      await request(http).delete(`/v1/auth/sessions/${native.id}`).set('Cookie', web).expect(204);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${phone.accessToken}`).expect(401);
      await request(http).delete(`/v1/auth/sessions/${native.id}`).set('Cookie', web).expect(404);
    });

    it("cannot revoke another account's session (404)", async () => {
      const victim = uniqueEmail();
      const attacker = uniqueEmail();
      await register({ email: victim }).expect(201);
      await register({ email: attacker }).expect(201);
      const victimTokens = await loginNative(victim);
      const victimSessions = SessionList.parse(
        (await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${victimTokens.accessToken}`)).body,
      ).data;
      const attackerTokens = await loginNative(attacker);
      await request(http)
        .delete(`/v1/auth/sessions/${victimSessions[0]!.id}`)
        .set('Authorization', `Bearer ${attackerTokens.accessToken}`)
        .expect(404);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${victimTokens.accessToken}`).expect(200);
    });

    it('revoke-others keeps the caller and ends everything else', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const keep = await loginNative(email);
      const other = await loginNative(email);
      const browser = sessionCookie(await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }));

      await request(http).post('/v1/auth/sessions/revoke-others').set('Authorization', `Bearer ${keep.accessToken}`).expect(204);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${other.accessToken}`).expect(401);
      await request(http).get('/v1/auth/sessions').set('Cookie', browser).expect(401);
      const mine = SessionList.parse(
        (await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${keep.accessToken}`).expect(200)).body,
      ).data;
      expect(mine).toHaveLength(1);
      expect(mine[0]!.current).toBe(true);
    });

    it('logout ends the cookie session and the native sign-in', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const browser = sessionCookie(await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }));
      await request(http).post('/v1/auth/logout').set('Cookie', browser).expect(204);
      await request(http).get('/v1/auth/sessions').set('Cookie', browser).expect(401);

      const phone = await loginNative(email);
      await request(http).post('/v1/auth/logout').set('Authorization', `Bearer ${phone.accessToken}`).send({ refreshToken: phone.refreshToken }).expect(204);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${phone.accessToken}`).expect(401);
      await request(http).post('/v1/auth/token/refresh').send({ refreshToken: phone.refreshToken }).expect(401);
    });
  });

  describe('passwords', () => {
    it('change: requires the current password, then ends the other sign-ins (BR-ACC-5)', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const me = await loginNative(email);
      const other = await loginNative(email);
      const auth = { Authorization: `Bearer ${me.accessToken}` };

      const wrong = await request(http)
        .post('/v1/auth/password/change')
        .set(auth)
        .send({ currentPassword: 'not-my-password', newPassword: 'another-long-password' })
        .expect(422);
      expect(problem(wrong).code).toBe('INVALID_CREDENTIALS');

      await request(http)
        .post('/v1/auth/password/change')
        .set(auth)
        .send({ currentPassword: PASSWORD, newPassword: 'another-long-password' })
        .expect(204);
      await request(http).get('/v1/auth/sessions').set(auth).expect(200);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${other.accessToken}`).expect(401);
      await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }).expect(401);
      await request(http).post('/v1/auth/login').send({ email, password: 'another-long-password' }).expect(200);
    });

    it('forgot/reset: uniform answer, single-use link, every session ends', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const phone = await loginNative(email);

      const before = mail.mails.length;
      await request(http).post('/v1/auth/password/forgot').send({ email: uniqueEmail() }).expect(204);
      await request(http).post('/v1/auth/password/forgot').send({ email }).expect(204);
      await vi.waitFor(() => expect(mail.mails.length).toBe(before + 1));
      const sent = mail.mails.at(-1)!;
      expect(sent.to.map((a) => a.address)).toEqual([email]);
      const token = sent.link(/reset-password/).searchParams.get('token')!;

      await request(http).post('/v1/auth/password/reset').send({ token, password: 'brand-new-password' }).expect(204);
      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${phone.accessToken}`).expect(401);
      await request(http).post('/v1/auth/login').send({ email, password: 'brand-new-password' }).expect(200);

      const again = await request(http).post('/v1/auth/password/reset').send({ token, password: 'yet-another-password' }).expect(400);
      expect(problem(again).code).toBe('PASSWORD_RESET_INVALID');
    });
  });

  describe('suspension (BR-ACC-7)', () => {
    it('signs out existing sessions and refuses sign-in', async () => {
      const email = uniqueEmail();
      await register({ email }).expect(201);
      const phone = await loginNative(email);
      await pool.query(`UPDATE users SET status = 'suspended', suspended_at = now() WHERE email = $1`, [email]);

      await request(http).get('/v1/auth/sessions').set('Authorization', `Bearer ${phone.accessToken}`).expect(401);
      await request(http).post('/v1/auth/token/refresh').send({ refreshToken: phone.refreshToken }).expect(401);
      const res = await request(http).post('/v1/auth/login').send({ email, password: PASSWORD }).expect(403);
      expect(problem(res).code).toBe('ACCOUNT_SUSPENDED');
    });
  });
});

describe('Authentication rate limits', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3', PASSWORD_RESET_RATE_LIMIT_PER_HOUR: '2' });
  });
  afterAll(async () => {
    await app.close();
  });

  it('limits sign-in attempts per IP/email and answers 429 with Retry-After', async () => {
    const email = uniqueEmail();
    for (let attempt = 0; attempt < 3; attempt++) {
      await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password: 'x' }).expect(401);
    }
    const res = await request(app.getHttpServer()).post('/v1/auth/login').send({ email, password: 'x' }).expect(429);
    expect(ProblemDetails.parse(res.body).code).toBe('RATE_LIMITED');
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits password reset requests per hour', async () => {
    const email = uniqueEmail();
    for (let attempt = 0; attempt < 2; attempt++) {
      await request(app.getHttpServer()).post('/v1/auth/password/forgot').send({ email }).expect(204);
    }
    await request(app.getHttpServer()).post('/v1/auth/password/forgot').send({ email }).expect(429);
  });
});
