import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  AuthResponse,
  CategoryList,
  DeletionStatus,
  InterestsResponse,
  MeResponse,
  ProblemDetails,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { SchedulerRegistry } from '@nestjs/schedule';
import { PG_POOL } from '../src/database/database.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { createTestApp } from './support/test-app.js';
import { truncateAll } from './support/test-database.js';

const PASSWORD = 'correct-horse-battery';
const SPORTS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01';
const OUTDOORS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02';

const email = () => `acct-${randomUUID().slice(0, 8)}@example.com`;
const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Categories and accounts (M1)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;

  /** Registers natively and returns the address plus a bearer header. */
  const signUp = async (accountType: 'explorer' | 'club' = 'explorer') => {
    const address = email();
    const res = await request(http)
      .post('/v1/auth/register')
      .send({ accountType, email: address, password: PASSWORD, displayName: 'Sam', dateOfBirth: '1991-03-04', client: 'native' })
      .expect(201);
    const { user, tokens } = AuthResponse.parse(res.body);
    return { email: address, id: user.id, auth: { Authorization: `Bearer ${tokens!.accessToken}` } };
  };
  const signIn = async (address: string) => {
    const res = await request(http).post('/v1/auth/login').send({ email: address, password: PASSWORD, client: 'native' }).expect(200);
    return { Authorization: `Bearer ${AuthResponse.parse(res.body).tokens!.accessToken}` };
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    // Keep the migrated category catalogue; empty everything that belongs to users.
    await pool.query('TRUNCATE users CASCADE');
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users CASCADE');
    await app.close();
  });

  describe('GET /v1/categories', () => {
    it('lists the migrated catalogue to anyone, in display order, with stable ids', async () => {
      const { data } = CategoryList.parse((await request(http).get('/v1/categories').expect(200)).body);
      expect(data).toHaveLength(12);
      expect(data[0]).toEqual({ id: SPORTS, slug: 'sports', name: 'Sports', parentId: null, sortOrder: 10 });
      expect(data.map((c) => c.sortOrder)).toEqual([...data.map((c) => c.sortOrder)].sort((a, b) => a - b));
    });

    it('hides inactive categories', async () => {
      await pool.query(`UPDATE categories SET active = false WHERE slug = 'volunteering'`);
      try {
        const { data } = CategoryList.parse((await request(http).get('/v1/categories')).body);
        expect(data.map((c) => c.slug)).not.toContain('volunteering');
      } finally {
        await pool.query(`UPDATE categories SET active = true WHERE slug = 'volunteering'`);
      }
    });
  });

  describe('profile', () => {
    it('GET /v1/me returns private fields to the owner only', async () => {
      const me = await signUp();
      const body = MeResponse.parse((await request(http).get('/v1/me').set(me.auth).expect(200)).body);
      expect(body).toMatchObject({ id: me.id, email: me.email, dateOfBirth: '1991-03-04', interests: [], deletion: null });
      await request(http).get('/v1/me').expect(401);
    });

    it('PATCH /v1/me updates, clears with null, and keeps omitted fields', async () => {
      const me = await signUp();
      const updated = MeResponse.parse(
        (
          await request(http)
            .patch('/v1/me')
            .set(me.auth)
            .send({ displayName: ' Sam K. ', username: 'Sam.Runs', phone: '+36301234567', location: { lat: 47.5, lng: 19.04 }, city: 'Budapest' })
            .expect(200)
        ).body,
      );
      expect(updated).toMatchObject({ displayName: 'Sam K.', username: 'sam.runs', phone: '+36301234567', location: { lat: 47.5, lng: 19.04 } });

      const cleared = MeResponse.parse(
        (await request(http).patch('/v1/me').set(me.auth).send({ phone: null, location: null }).expect(200)).body,
      );
      expect(cleared).toMatchObject({ phone: null, location: null, username: 'sam.runs', city: 'Budapest' });
    });

    it('rejects taken usernames case-insensitively (409 USERNAME_TAKEN)', async () => {
      const first = await signUp();
      const second = await signUp();
      await request(http).patch('/v1/me').set(first.auth).send({ username: 'unique.one' }).expect(200);
      const res = await request(http).patch('/v1/me').set(second.auth).send({ username: 'UNIQUE.one' }).expect(409);
      expect(problem(res).code).toBe('USERNAME_TAKEN');
    });

    it('validates fields and refuses date of birth, email and empty updates', async () => {
      const me = await signUp();
      for (const body of [
        { phone: '0630123' },
        { location: { lat: 91, lng: 0 } },
        { username: 'no spaces allowed' },
        { dateOfBirth: '2010-01-01' },
        { email: 'new@example.com' },
        {},
      ]) {
        const res = await request(http).patch('/v1/me').set(me.auth).send(body).expect(400);
        expect(problem(res).code).toBe('VALIDATION_FAILED');
      }
    });
  });

  describe('interests', () => {
    it('replaces the whole set idempotently, and an empty list clears it', async () => {
      const me = await signUp();
      const set = InterestsResponse.parse(
        (await request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [OUTDOORS, SPORTS] }).expect(200)).body,
      );
      expect(set.data.map((c) => c.id)).toEqual([SPORTS, OUTDOORS]);
      await request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [OUTDOORS, SPORTS] }).expect(200);
      expect(MeResponse.parse((await request(http).get('/v1/me').set(me.auth)).body).interests).toHaveLength(2);
      const cleared = InterestsResponse.parse(
        (await request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [] }).expect(200)).body,
      );
      expect(cleared.data).toEqual([]);
    });

    it('overlapping replaces from one user (double tap) all succeed and leave one consistent set', async () => {
      const me = await signUp();
      const results = await Promise.all(
        [[SPORTS, OUTDOORS], [OUTDOORS], [SPORTS, OUTDOORS], [SPORTS]].map((categoryIds) =>
          request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      const final = MeResponse.parse((await request(http).get('/v1/me').set(me.auth)).body).interests.map((c) => c.id);
      expect([[SPORTS, OUTDOORS], [OUTDOORS], [SPORTS]]).toContainEqual(final);
    });

    it('rejects unknown categories (422), duplicates and more than 20 (400)', async () => {
      const me = await signUp();
      const unknown = await request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [randomUUID()] }).expect(422);
      expect(problem(unknown).code).toBe('UNKNOWN_CATEGORY');
      await request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [SPORTS, SPORTS] }).expect(400);
      await request(http)
        .put('/v1/me/interests')
        .set(me.auth)
        .send({ categoryIds: Array.from({ length: 21 }, () => randomUUID()) })
        .expect(400);
    });

    it('is explorer-only: club accounts get 403', async () => {
      const club = await signUp('club');
      const res = await request(http).put('/v1/me/interests').set(club.auth).send({ categoryIds: [SPORTS] }).expect(403);
      expect(problem(res).code).toBe('FORBIDDEN');
    });
  });

  describe('deletion (BR-ACC-8)', () => {
    it('needs the password, ends other sessions, and restricts the account until cancelled', async () => {
      const me = await signUp();
      const otherDevice = await signIn(me.email);

      const wrong = await request(http).post('/v1/me/deletion').set(me.auth).send({ password: 'not-the-password' }).expect(422);
      expect(problem(wrong).code).toBe('INVALID_CREDENTIALS');

      const status = DeletionStatus.parse(
        (await request(http).post('/v1/me/deletion').set(me.auth).send({ password: PASSWORD }).expect(200)).body,
      );
      const graceMs = new Date(status.scheduledFor).getTime() - new Date(status.requestedAt).getTime();
      expect(graceMs).toBe(14 * 86_400_000);

      // Other sign-ins end; the current one stays, restricted.
      await request(http).get('/v1/me').set(otherDevice).expect(401);
      const me1 = MeResponse.parse((await request(http).get('/v1/me').set(me.auth).expect(200)).body);
      expect(me1).toMatchObject({ status: 'pending_deletion', deletion: { scheduledFor: status.scheduledFor } });
      await request(http).get('/v1/auth/sessions').set(me.auth).expect(200);

      for (const call of [
        request(http).put('/v1/me/interests').set(me.auth).send({ categoryIds: [SPORTS] }),
        request(http).patch('/v1/me').set(me.auth).send({ displayName: 'Nope' }),
        request(http).post('/v1/me/deletion').set(me.auth).send({ password: PASSWORD }),
        request(http).post('/v1/auth/password/change').set(me.auth).send({ currentPassword: PASSWORD, newPassword: 'another-long-one' }),
      ]) {
        const res = await call.expect(403);
        expect(problem(res).code).toBe('ACCOUNT_PENDING_DELETION');
      }

      // Signing in again works, but the new session is restricted too.
      const again = await signIn(me.email);
      await request(http).patch('/v1/me').set(again).send({ displayName: 'Nope' }).expect(403);

      await request(http).delete('/v1/me/deletion').set(me.auth).expect(204);
      await request(http).delete('/v1/me/deletion').set(me.auth).expect(204);
      const restored = MeResponse.parse(
        (await request(http).patch('/v1/me').set(me.auth).send({ displayName: 'Back' }).expect(200)).body,
      );
      expect(restored).toMatchObject({ status: 'active', deletion: null, displayName: 'Back' });
    });

    it('admin accounts cannot delete themselves (403)', async () => {
      const me = await signUp();
      await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [me.id]);
      const res = await request(http).post('/v1/me/deletion').set(me.auth).send({ password: PASSWORD }).expect(403);
      expect(problem(res).code).toBe('FORBIDDEN');
    });

    it('anonymizes accounts once the grace period ends, and only those', async () => {
      const due = await signUp();
      const notYet = await signUp();
      await request(http).put('/v1/me/interests').set(due.auth).send({ categoryIds: [SPORTS] }).expect(200);
      await request(http).patch('/v1/me').set(due.auth).send({ username: 'soon.gone', phone: '+36301234567', city: 'Pécs' }).expect(200);
      for (const account of [due, notYet]) {
        await request(http).post('/v1/me/deletion').set(account.auth).send({ password: PASSWORD }).expect(200);
      }
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '15 days' WHERE id = $1`, [due.id]);

      const sweep = app.get(AccountsService);
      expect(await sweep.anonymizeDueAccounts()).toBe(1);
      expect(await sweep.anonymizeDueAccounts()).toBe(0);

      const { rows } = await pool.query(
        `SELECT u.status, u.email, u.password_hash, p.display_name, p.username, p.phone, p.city, p.date_of_birth,
                (SELECT count(*)::int FROM user_interests WHERE user_id = u.id) AS interests,
                (SELECT count(*)::int FROM auth_refresh_tokens WHERE user_id = u.id) AS tokens,
                (SELECT count(*)::int FROM auth_refresh_token_families WHERE user_id = u.id) AS families
           FROM users u JOIN user_profiles p ON p.user_id = u.id WHERE u.id = $1`,
        [due.id],
      );
      expect(rows[0]).toEqual({
        status: 'deleted',
        email: `deleted+${due.id}@deleted.invalid`,
        password_hash: null,
        display_name: 'Deleted user',
        username: null,
        phone: null,
        city: null,
        date_of_birth: null,
        interests: 0,
        tokens: 0,
        families: 0,
      });
      await request(http).get('/v1/me').set(due.auth).expect(401);
      await request(http).post('/v1/auth/login').send({ email: due.email, password: PASSWORD }).expect(401);

      const { rows: untouched } = await pool.query(`SELECT status FROM users WHERE id = $1`, [notYet.id]);
      expect(untouched[0].status).toBe('pending_deletion');
    });
  });
});

describe('Scheduled sweep registration', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('JOBS_ENABLED=%s registers the sweeps: %s', async (flag, expected) => {
    const app = await createTestApp({ JOBS_ENABLED: flag });
    try {
      const registry = app.get(SchedulerRegistry);
      for (const job of ['account-deletion-sweep', 'media-sweep', 'series-horizon', 'bookings-sweep', 'activity-reminders']) {
        expect(registry.doesExist('cron', job), job).toBe(expected);
      }
    } finally {
      await app.close();
    }
  });
});

describe('Account deletion sweep concurrency', () => {
  let app: NestExpressApplication;
  let pool: Pool;

  beforeAll(async () => {
    app = await createTestApp();
    pool = app.get(PG_POOL);
  });
  afterAll(async () => {
    await truncateAll(pool).catch(() => undefined);
    await app.close();
  });

  it('parallel sweeps anonymize each due account exactly once', async () => {
    await pool.query('TRUNCATE users CASCADE');
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, account_type, status, deletion_requested_at)
       SELECT 'sweep-' || g || '@example.com', 'explorer', 'pending_deletion', now() - interval '30 days'
         FROM generate_series(1, 150) g RETURNING id`,
    );
    await pool.query(
      `INSERT INTO user_profiles (user_id, display_name) SELECT unnest($1::uuid[]), 'Sweep'`,
      [rows.map((r) => r.id)],
    );
    const sweep = app.get(AccountsService);
    const counts = await Promise.all([1, 2, 3, 4].map(() => sweep.anonymizeDueAccounts()));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(150);
    const { rows: left } = await pool.query(`SELECT count(*)::int AS n FROM users WHERE status <> 'deleted'`);
    expect(left[0].n).toBe(0);
  });
});
