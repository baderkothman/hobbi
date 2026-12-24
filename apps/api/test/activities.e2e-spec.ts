import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  ActivityPage,
  ActivitySearchPage,
  ActivitySessionPage,
  ActivitySessionView,
  ActivityView,
  AuthResponse,
  ClubSearchPage,
  ClubView,
  LocationView,
  ProblemDetails,
  RecommendationList,
  SeriesList,
  SeriesView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { SeriesService } from '../src/modules/activities/series.service.js';
import { createTestApp } from './support/test-app.js';

const PASSWORD = 'correct-horse-battery';
const DAY = 86_400_000;
const SPORTS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01';
const OUTDOORS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02';
const MUSIC = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b05';
const BUDAPEST = { lat: 47.4979, lng: 19.0402 };
const DEBRECEN = { lat: 47.5316, lng: 21.6273 };

type Auth = Record<string, string>;
interface Account {
  id: string;
  email: string;
  auth: Auth;
}

const problem = (res: request.Response) => ProblemDetails.parse(res.body);
/** An instant `days` from now (relative dates only: tests never go stale). */
const inDays = (days: number, hours = 0) => new Date(Date.now() + days * DAY + hours * 3_600_000).toISOString();
const localTime = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

describe('Activities, sessions, series and discovery (M4)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;

  const signUp = async (accountType: 'explorer' | 'club' = 'club'): Promise<Account> => {
    const email = `act-${randomUUID().slice(0, 8)}@example.com`;
    const res = await request(http)
      .post('/v1/auth/register')
      .send({ accountType, email, password: PASSWORD, displayName: 'Dana', dateOfBirth: '1985-02-14', client: 'native' })
      .expect(201);
    const body = AuthResponse.parse(res.body);
    return { id: body.user.id, email, auth: { Authorization: `Bearer ${body.tokens!.accessToken}` } };
  };

  /** A club, optionally verified with an active subscription (set directly: M3 covers those flows), with one location. */
  const makeClub = async (owner: Account, options: { name?: string; ready?: boolean; at?: { lat: number; lng: number }; city?: string } = {}) => {
    const club = ClubView.parse(
      (await request(http).post('/v1/clubs').set(owner.auth).send({ name: options.name ?? `Club ${randomUUID().slice(0, 6)}` }).expect(201)).body,
    );
    if (options.ready !== false) {
      await pool.query(`UPDATE clubs SET verification_status = 'verified' WHERE id = $1`, [club.id]);
      await pool.query(`UPDATE club_subscriptions SET status = 'active', current_period_end = now() + interval '30 days' WHERE club_id = $1`, [club.id]);
    }
    const location = LocationView.parse(
      (
        await request(http)
          .post(`/v1/clubs/${club.id}/locations`)
          .set(owner.auth)
          .send({ name: 'Venue', addressLine1: 'Fő utca 1', city: options.city ?? 'Budapest', countryCode: 'HU', location: options.at ?? BUDAPEST })
          .expect(201)
      ).body,
    );
    return { clubId: club.id, locationId: location.id };
  };

  const createActivity = async (auth: Auth, clubId: string, body: Record<string, unknown>) =>
    ActivityView.parse((await request(http).post(`/v1/clubs/${clubId}/activities`).set(auth).send({ title: 'Beginner bouldering', categoryId: SPORTS, ...body }).expect(201)).body);

  const addSession = async (auth: Auth, activityId: string, body: Record<string, unknown> = {}) =>
    ActivitySessionView.parse(
      (
        await request(http)
          .post(`/v1/activities/${activityId}/sessions`)
          .set(auth)
          .send({ startsAt: inDays(3), endsAt: inDays(3, 2), timezone: 'Europe/Budapest', ...body })
          .expect(201)
      ).body,
    );

  /** A published activity with one session in `days` days. */
  const publishedActivity = async (auth: Auth, clubId: string, locationId: string, body: Record<string, unknown> = {}, days = 3) => {
    const activity = await createActivity(auth, clubId, { locationId, price: { amountMinor: 3500, currency: 'HUF' }, defaultCapacity: 10, ...body });
    const session = await addSession(auth, activity.id, { startsAt: inDays(days), endsAt: inDays(days, 2) });
    await request(http).post(`/v1/activities/${activity.id}/publish`).set(auth).expect(200);
    return { activity, session };
  };

  const addManager = async (owner: Account, clubId: string, account: Account, permissions: string[]) => {
    await request(http).post(`/v1/clubs/${clubId}/manager-invitations`).set(owner.auth).send({ email: account.email, permissions }).expect(201);
    const token = mail.mails.filter((m) => m.to.some((a) => a.address === account.email)).at(-1)!.link(/club-invitations/).searchParams.get('token')!;
    await request(http).post('/v1/manager-invitations/accept').set(account.auth).send({ token }).expect(200);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await app.close();
  });

  // ------------------------------------------------------------------ the sweep

  describe('authorization sweep: every M4 management route × every role', () => {
    const roles = ['anonymous', 'explorer', 'otherOwner', 'managerNoPerm', 'managerProfileOnly', 'managerAllPerm', 'owner', 'removedManager'] as const;
    type Role = (typeof roles)[number];
    let who: Record<Role, Auth>;
    let ownerAuth: Auth;
    let clubId: string;
    let locationId: string;

    beforeAll(async () => {
      const owner = await signUp();
      ownerAuth = owner.auth;
      const otherOwner = await signUp();
      const noPerm = await signUp();
      const profileOnly = await signUp();
      const allPerm = await signUp();
      const removed = await signUp();
      const explorer = await signUp('explorer');
      ({ clubId, locationId } = await makeClub(owner, { name: 'Sweep Climbing' }));
      await makeClub(otherOwner, { name: 'Other Club' });
      await addManager(owner, clubId, noPerm, []);
      await addManager(owner, clubId, profileOnly, ['club.profile']);
      await addManager(owner, clubId, allPerm, ['activities.manage']);
      await addManager(owner, clubId, removed, ['activities.manage']);
      await request(http).delete(`/v1/clubs/${clubId}/managers/${removed.id}`).set(owner.auth).expect(204);
      who = {
        anonymous: {},
        explorer: explorer.auth,
        otherOwner: otherOwner.auth,
        managerNoPerm: noPerm.auth,
        managerProfileOnly: profileOnly.auth,
        managerAllPerm: allPerm.auth,
        owner: owner.auth,
        removedManager: removed.auth,
      };
    });

    /**
     * `club`: club-scoped (403 for non-managers); `visible`: the target activity is published, so
     * non-managers can see it and get 403; `hidden`: the target is a draft, so they get 404.
     */
    type Target = 'club' | 'visible' | 'hidden';
    const fresh = async () => publishedActivity(ownerAuth, clubId, locationId);
    const routes: Array<{ name: string; target: Target; ok: number; call: (auth: Auth) => Promise<request.Response> }> = [
      { name: 'POST club activity', target: 'club', ok: 201, call: async (a) => request(http).post(`/v1/clubs/${clubId}/activities`).set(a).send({ title: 'Sweep', categoryId: SPORTS }) },
      { name: 'PATCH activity', target: 'visible', ok: 200, call: async (a) => request(http).patch(`/v1/activities/${(await fresh()).activity.id}`).set(a).send({ description: 'x' }) },
      {
        name: 'DELETE draft activity',
        target: 'hidden',
        ok: 204,
        call: async (a) => request(http).delete(`/v1/activities/${(await createActivity(ownerAuth, clubId, {})).id}`).set(a),
      },
      {
        name: 'POST publish (unpublished activity)',
        target: 'visible',
        ok: 200,
        call: async (a) => {
          const { activity } = await fresh();
          await request(http).post(`/v1/activities/${activity.id}/unpublish`).set(ownerAuth).expect(200);
          // Unpublished is hidden from the public, so non-managers get 404 here, as for drafts.
          return request(http).post(`/v1/activities/${activity.id}/publish`).set(a);
        },
      },
      { name: 'POST unpublish', target: 'visible', ok: 200, call: async (a) => request(http).post(`/v1/activities/${(await fresh()).activity.id}/unpublish`).set(a) },
      { name: 'POST session', target: 'visible', ok: 201, call: async (a) => request(http).post(`/v1/activities/${(await fresh()).activity.id}/sessions`).set(a).send({ startsAt: inDays(5), endsAt: inDays(5, 1), timezone: 'Europe/Budapest' }) },
      { name: 'PATCH session', target: 'visible', ok: 200, call: async (a) => request(http).patch(`/v1/sessions/${(await fresh()).session.id}`).set(a).send({ capacity: 12 }) },
      { name: 'POST cancel session', target: 'visible', ok: 200, call: async (a) => request(http).post(`/v1/sessions/${(await fresh()).session.id}/cancel`).set(a).send({ reason: 'Wall closed' }) },
      {
        name: 'POST series',
        target: 'visible',
        ok: 201,
        call: async (a) =>
          request(http)
            .post(`/v1/activities/${(await fresh()).activity.id}/series`)
            .set(a)
            .send({ frequency: 'weekly', byWeekday: [2], startsOn: inDays(0).slice(0, 10), endsOn: inDays(30).slice(0, 10), localStartTime: '18:30', durationMinutes: 60, timezone: 'Europe/Budapest' }),
      },
      { name: 'GET series', target: 'visible', ok: 200, call: async (a) => request(http).get(`/v1/activities/${(await fresh()).activity.id}/series`).set(a) },
    ];

    const expected = (role: Role, target: Target, ok: number, unpublishedTarget: boolean): number => {
      if (role === 'owner' || role === 'managerAllPerm') return ok;
      if (role === 'anonymous') return 401;
      if (target === 'hidden' || (target === 'visible' && unpublishedTarget)) return 404;
      return 403;
    };

    for (const route of routes) {
      it(route.name, async () => {
        const actual: Record<string, number> = {};
        const want: Record<string, number> = {};
        for (const role of roles) {
          actual[role] = (await route.call(who[role])).status;
          want[role] = expected(role, route.target, route.ok, route.name.includes('unpublished activity'));
        }
        expect(actual).toEqual(want);
      });
    }

    it('series edits follow the same rule (ids resolve to their activity)', async () => {
      const { activity } = await fresh();
      const series = SeriesView.parse(
        (
          await request(http)
            .post(`/v1/activities/${activity.id}/series`)
            .set(ownerAuth)
            .send({ frequency: 'daily', startsOn: inDays(1).slice(0, 10), endsOn: inDays(10).slice(0, 10), localStartTime: '07:00', durationMinutes: 45, timezone: 'Europe/Budapest' })
            .expect(201)
        ).body,
      );
      const actual: Record<string, number> = {};
      for (const role of roles) actual[role] = (await request(http).patch(`/v1/series/${series.id}`).set(who[role]).send({ durationMinutes: 50 })).status;
      expect(actual).toEqual(Object.fromEntries(roles.map((r) => [r, expected(r, 'visible', 200, false)])));
      expect((await request(http).post(`/v1/series/${series.id}/end`).set(who.managerProfileOnly)).status).toBe(403);
      expect((await request(http).post(`/v1/series/${series.id}/end`).set(who.managerAllPerm)).status).toBe(200);
    });

    it('drafts are invisible to everyone but managers; unknown ids are 404 for all', async () => {
      const draft = await createActivity(ownerAuth, clubId, {});
      const actual: Record<string, number> = {};
      for (const role of roles) actual[role] = (await request(http).get(`/v1/activities/${draft.id}`).set(who[role])).status;
      expect(actual).toEqual({
        anonymous: 404,
        explorer: 404,
        otherOwner: 404,
        managerNoPerm: 404,
        managerProfileOnly: 404,
        managerAllPerm: 200,
        owner: 200,
        removedManager: 404,
      });
      for (const role of roles) {
        expect((await request(http).get(`/v1/activities/${draft.id}/sessions`).set(who[role])).status).toBe(actual[role]);
      }
      const missing = randomUUID();
      expect((await request(http).patch(`/v1/activities/${missing}`).set(ownerAuth).send({ title: 'Nope' })).status).toBe(404);
      expect((await request(http).patch(`/v1/sessions/${missing}`).set(ownerAuth).send({ capacity: 3 })).status).toBe(404);
      expect((await request(http).post(`/v1/series/${missing}/end`).set(ownerAuth)).status).toBe(404);
      expect((await request(http).post(`/v1/clubs/${missing}/activities`).set(ownerAuth).send({ title: 'Nope', categoryId: SPORTS })).status).toBe(404);
    });

    it('club activity lists: the public sees published ones, managers see all and filter by status', async () => {
      const draft = await createActivity(ownerAuth, clubId, { title: 'Listed draft' });
      const publicList = ActivityPage.parse((await request(http).get(`/v1/clubs/${clubId}/activities?limit=100`).expect(200)).body);
      expect(publicList.data.every((a) => a.status === 'published' && a.management === null)).toBe(true);
      const drafts = ActivityPage.parse((await request(http).get(`/v1/clubs/${clubId}/activities?status=draft&limit=100`).set(who.managerAllPerm).expect(200)).body);
      expect(drafts.data.map((a) => a.id)).toContain(draft.id);
      expect(drafts.data.every((a) => a.status === 'draft' && a.management !== null)).toBe(true);
      // Others asking for drafts still get published ones only.
      const sneaky = ActivityPage.parse((await request(http).get(`/v1/clubs/${clubId}/activities?status=draft`).set(who.managerProfileOnly).expect(200)).body);
      expect(sneaky.data.every((a) => a.status === 'published')).toBe(true);
    });
  });

  // ---------------------------------------------------------------- lifecycle

  describe('activity lifecycle and publishing gates (BR-ACT-1..4)', () => {
    let owner: Account;

    beforeAll(async () => {
      owner = await signUp();
    });

    it('drafts need only title and category; publishing checks every gate in order', async () => {
      const { clubId, locationId } = await makeClub(owner, { ready: false });
      const draft = await createActivity(owner.auth, clubId, {});
      expect(draft).toMatchObject({ status: 'draft', location: null, price: null, defaultCapacity: null, management: { unpublishedByAdmin: false } });
      const publish = () => request(http).post(`/v1/activities/${draft.id}/publish`).set(owner.auth);

      expect(problem(await publish().expect(422)).code).toBe('CLUB_NOT_VERIFIED');
      await pool.query(`UPDATE clubs SET verification_status = 'verified' WHERE id = $1`, [clubId]);
      expect(problem(await publish().expect(422)).code).toBe('SUBSCRIPTION_REQUIRED');
      await pool.query(`UPDATE club_subscriptions SET status = 'active', current_period_end = now() + interval '30 days' WHERE club_id = $1`, [clubId]);
      const incomplete = problem(await publish().expect(422));
      expect(incomplete.code).toBe('ACTIVITY_INCOMPLETE');
      expect(incomplete.errors?.map((e) => e.path).sort()).toEqual(['defaultCapacity', 'locationId', 'price']);

      await request(http)
        .patch(`/v1/activities/${draft.id}`)
        .set(owner.auth)
        .send({ locationId, price: { amountMinor: 0, currency: 'huf' }, defaultCapacity: 8 })
        .expect(200);
      expect(problem(await publish().expect(422)).code).toBe('NO_UPCOMING_SESSION');

      const session = await addSession(owner.auth, draft.id);
      expect(session).toMatchObject({ capacity: 8, availableSeats: 8, status: 'scheduled', location: { id: locationId } });
      const published = ActivityView.parse((await publish().expect(200)).body);
      expect(published).toMatchObject({ status: 'published', price: { amountMinor: 0, currency: 'HUF' } });
      expect(published.publishedAt).not.toBeNull();
      expect(problem(await publish().expect(409)).code).toBe('ACTIVITY_INVALID_STATE');

      // Public view: no management block.
      expect(ActivityView.parse((await request(http).get(`/v1/activities/${draft.id}`).expect(200)).body).management).toBeNull();
    });

    it('published activities keep required fields, cannot be deleted, and unpublishing hides them', async () => {
      const { clubId, locationId } = await makeClub(owner);
      const { activity } = await publishedActivity(owner.auth, clubId, locationId);
      const cleared = problem(await request(http).patch(`/v1/activities/${activity.id}`).set(owner.auth).send({ locationId: null, price: null }).expect(422));
      expect(cleared.code).toBe('ACTIVITY_INCOMPLETE');
      expect(cleared.errors?.map((e) => e.path).sort()).toEqual(['body.locationId', 'body.price']);
      expect(problem(await request(http).delete(`/v1/activities/${activity.id}`).set(owner.auth).expect(409)).code).toBe('ACTIVITY_NOT_DRAFT');

      await request(http).post(`/v1/activities/${activity.id}/unpublish`).set(owner.auth).expect(200);
      await request(http).get(`/v1/activities/${activity.id}`).expect(404);
      expect(problem(await request(http).post(`/v1/activities/${activity.id}/unpublish`).set(owner.auth).expect(409)).code).toBe('ACTIVITY_INVALID_STATE');

      // Locked by an admin (M13 sets this): the club cannot republish.
      await pool.query(`UPDATE activities SET unpublished_by_admin = true WHERE id = $1`, [activity.id]);
      expect(problem(await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(422)).code).toBe('ACTIVITY_LOCKED_BY_ADMIN');
      await pool.query(`UPDATE activities SET unpublished_by_admin = false WHERE id = $1`, [activity.id]);
      await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(200);

      // The venue was archived after the draft chose it: named as such, not as a missing session.
      const venue = LocationView.parse(
        (
          await request(http)
            .post(`/v1/clubs/${clubId}/locations`)
            .set(owner.auth)
            .send({ name: 'Pop-up wall', addressLine1: 'Fő utca 9', city: 'Budapest', countryCode: 'HU', location: BUDAPEST })
            .expect(201)
        ).body,
      );
      const popUp = await createActivity(owner.auth, clubId, { locationId: venue.id, price: { amountMinor: 0, currency: 'HUF' }, defaultCapacity: 4 });
      await addSession(owner.auth, popUp.id);
      await request(http).delete(`/v1/clubs/${clubId}/locations/${venue.id}`).set(owner.auth).expect(204);
      expect(problem(await request(http).post(`/v1/activities/${popUp.id}/publish`).set(owner.auth).expect(422)).code).toBe('INVALID_LOCATION');

      // Only cancelled or past sessions left: nothing upcoming to book.
      const { activity: other, session } = await publishedActivity(owner.auth, clubId, locationId);
      await request(http).post(`/v1/activities/${other.id}/unpublish`).set(owner.auth).expect(200);
      await request(http).post(`/v1/sessions/${session.id}/cancel`).set(owner.auth).send({ reason: 'Wall closed' }).expect(200);
      expect(problem(await request(http).post(`/v1/activities/${other.id}/publish`).set(owner.auth).expect(422)).code).toBe('NO_UPCOMING_SESSION');
    });

    it('drafts delete with their sessions; references must be active and belong to the club', async () => {
      const { clubId, locationId } = await makeClub(owner);
      const other = await makeClub(await signUp());
      const draft = await createActivity(owner.auth, clubId, { defaultCapacity: 5 });
      const session = await addSession(owner.auth, draft.id);
      await request(http).delete(`/v1/activities/${draft.id}`).set(owner.auth).expect(204);
      await request(http).get(`/v1/activities/${draft.id}`).set(owner.auth).expect(404);
      expect((await pool.query('SELECT 1 FROM activity_sessions WHERE id = $1', [session.id])).rowCount).toBe(0);

      const post = (body: Record<string, unknown>) => request(http).post(`/v1/clubs/${clubId}/activities`).set(owner.auth).send({ title: 'Refs', categoryId: SPORTS, ...body });
      expect(problem(await post({ locationId: other.locationId }).expect(422)).code).toBe('INVALID_LOCATION');
      expect(problem(await post({ categoryId: randomUUID() }).expect(422)).code).toBe('UNKNOWN_CATEGORY');
      expect(problem(await post({ coverMediaId: randomUUID() }).expect(422)).code).toBe('INVALID_ACTIVITY_MEDIA');
      await post({ locationId, title: 'x' }).expect(400);
      await post({ price: { amountMinor: -1, currency: 'HUF' } }).expect(400);
      await post({ unexpected: true }).expect(400);

      await request(http).delete(`/v1/clubs/${clubId}/locations/${locationId}`).set(owner.auth).expect(204);
      expect(problem(await post({ locationId }).expect(422)).code).toBe('INVALID_LOCATION');
    });
  });

  // ----------------------------------------------------------------- sessions

  describe('sessions (BR-ACT-5..7)', () => {
    let owner: Account;
    let activityId: string;
    let sessionId: string;

    beforeAll(async () => {
      owner = await signUp();
      const { clubId, locationId } = await makeClub(owner);
      const created = await publishedActivity(owner.auth, clubId, locationId);
      activityId = created.activity.id;
      sessionId = created.session.id;
    });

    it('rejects past sessions, unknown zones and missing capacity', async () => {
      const post = (body: Record<string, unknown>) =>
        request(http).post(`/v1/activities/${activityId}/sessions`).set(owner.auth).send({ startsAt: inDays(2), endsAt: inDays(2, 1), timezone: 'Europe/Budapest', ...body });
      expect(problem(await post({ startsAt: inDays(-1), endsAt: inDays(-1, 1) }).expect(422)).code).toBe('SESSION_IN_PAST');
      expect(problem(await post({ timezone: 'Mars/Olympus' }).expect(422)).code).toBe('INVALID_TIMEZONE');
      await post({ endsAt: inDays(1) }).expect(400);
      const { clubId } = await makeClub(owner);
      const noDefault = await createActivity(owner.auth, clubId, {});
      const missing = await request(http)
        .post(`/v1/activities/${noDefault.id}/sessions`)
        .set(owner.auth)
        .send({ startsAt: inDays(2), endsAt: inDays(2, 1), timezone: 'Europe/Budapest' })
        .expect(422);
      expect(problem(missing).code).toBe('ACTIVITY_INCOMPLETE');
    });

    it('capacity never drops below reserved seats; past and cancelled sessions are frozen', async () => {
      await pool.query('UPDATE activity_sessions SET reserved_count = 4 WHERE id = $1', [sessionId]);
      expect(problem(await request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ capacity: 3 }).expect(409)).code).toBe('CAPACITY_BELOW_RESERVED');
      const ok = ActivitySessionView.parse((await request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ capacity: 4 }).expect(200)).body);
      expect(ok).toMatchObject({ capacity: 4, availableSeats: 0 });
      await request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ endsAt: inDays(1) }).expect(400);
      expect(problem(await request(http).patch(`/v1/sessions/${sessionId}`).set(owner.auth).send({ startsAt: inDays(-1) }).expect(422)).code).toBe('SESSION_IN_PAST');

      const past = await addSession(owner.auth, activityId);
      await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [past.id]);
      expect(problem(await request(http).patch(`/v1/sessions/${past.id}`).set(owner.auth).send({ capacity: 20 }).expect(409)).code).toBe('SESSION_INVALID_STATE');
      expect(problem(await request(http).post(`/v1/sessions/${past.id}/cancel`).set(owner.auth).send({ reason: 'Too late' }).expect(409)).code).toBe('SESSION_INVALID_STATE');

      const doomed = await addSession(owner.auth, activityId, { startsAt: inDays(4), endsAt: inDays(4, 1) });
      const cancelled = ActivitySessionView.parse((await request(http).post(`/v1/sessions/${doomed.id}/cancel`).set(owner.auth).send({ reason: 'Wall closed' }).expect(200)).body);
      expect(cancelled).toMatchObject({ status: 'cancelled', cancelledReason: 'Wall closed' });
      expect(problem(await request(http).post(`/v1/sessions/${doomed.id}/cancel`).set(owner.auth).send({ reason: 'Again' }).expect(409)).code).toBe('SESSION_INVALID_STATE');
      expect(problem(await request(http).patch(`/v1/sessions/${doomed.id}`).set(owner.auth).send({ capacity: 9 }).expect(409)).code).toBe('SESSION_INVALID_STATE');

      // The public schedule: scheduled and upcoming only. Managers can look back and filter.
      const publicIds = ActivitySessionPage.parse((await request(http).get(`/v1/activities/${activityId}/sessions`).expect(200)).body).data.map((s) => s.id);
      expect(publicIds).toContain(sessionId);
      expect(publicIds).not.toContain(doomed.id);
      expect(publicIds).not.toContain(past.id);
      const lookBack = ActivitySessionPage.parse(
        (await request(http).get(`/v1/activities/${activityId}/sessions`).query({ from: inDays(-7) }).set(owner.auth).expect(200)).body,
      ).data.map((s) => s.id);
      expect(lookBack).toEqual(expect.arrayContaining([sessionId, doomed.id, past.id]));
      const onlyCancelled = ActivitySessionPage.parse((await request(http).get(`/v1/activities/${activityId}/sessions?status=cancelled`).set(owner.auth).expect(200)).body);
      expect(onlyCancelled.data.map((s) => s.id)).toEqual([doomed.id]);
    });

    it('concurrent capacity cuts and seat reservations never leave reserved above capacity', async () => {
      const session = await addSession(owner.auth, activityId, { capacity: 10, startsAt: inDays(6), endsAt: inDays(6, 1) });
      // Simulate bookings racing the edit: the guarded UPDATE decides, the check constraint backs it.
      const results = await Promise.all([
        request(http).patch(`/v1/sessions/${session.id}`).set(owner.auth).send({ capacity: 2 }),
        pool.query('UPDATE activity_sessions SET reserved_count = reserved_count + 3 WHERE id = $1 AND reserved_count + 3 <= capacity', [session.id]),
      ]);
      const { rows } = await pool.query<{ capacity: number; reserved_count: number }>('SELECT capacity, reserved_count FROM activity_sessions WHERE id = $1', [session.id]);
      expect(rows[0]!.reserved_count).toBeLessThanOrEqual(rows[0]!.capacity);
      expect([200, 409]).toContain(results[0].status);
    });

    it('session schedules paginate without repeats', async () => {
      const { clubId, locationId } = await makeClub(owner);
      const { activity } = await publishedActivity(owner.auth, clubId, locationId);
      for (let i = 0; i < 4; i++) await addSession(owner.auth, activity.id, { startsAt: inDays(10), endsAt: inDays(10, 1) }); // same start: ties by id
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query: Record<string, string> = cursor ? { limit: '2', cursor } : { limit: '2' };
        const page = ActivitySessionPage.parse((await request(http).get(`/v1/activities/${activity.id}/sessions`).query(query).expect(200)).body);
        seen.push(...page.data.map((s) => s.id));
        cursor = page.page.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
    });
  });

  // ------------------------------------------------------------------- series

  describe('recurring series (BR-ACT-9)', () => {
    let owner: Account;
    let activityId: string;

    const sessionsOf = async (seriesId: string) =>
      (
        await pool.query<{ id: string; starts_at: Date; series_slot: string; reserved_count: number; series_overridden: boolean }>(
          `SELECT id, starts_at, series_slot, reserved_count, series_overridden FROM activity_sessions WHERE series_id = $1 ORDER BY starts_at`,
          [seriesId],
        )
      ).rows;

    beforeAll(async () => {
      owner = await signUp();
      const { clubId, locationId } = await makeClub(owner);
      activityId = (await createActivity(owner.auth, clubId, { locationId, price: { amountMinor: 0, currency: 'EUR' }, defaultCapacity: 6 })).id;
    });

    it('generates a 90-day horizon at a fixed local time, idempotently', async () => {
      const series = SeriesView.parse(
        (
          await request(http)
            .post(`/v1/activities/${activityId}/series`)
            .set(owner.auth)
            .send({ frequency: 'weekly', byWeekday: [4, 2], startsOn: inDays(-3).slice(0, 10), localStartTime: '18:30', durationMinutes: 90, timezone: 'Europe/Budapest' })
            .expect(201)
        ).body,
      );
      expect(series).toMatchObject({ byWeekday: [2, 4], status: 'active', capacity: null, endsOn: null });
      expect(series.generatedUntil).not.toBeNull();
      const rows = await sessionsOf(series.id);
      expect(rows.length).toBeGreaterThanOrEqual(24);
      expect(rows.length).toBeLessThanOrEqual(27);
      for (const row of rows) {
        expect(row.starts_at.getTime()).toBeGreaterThan(Date.now());
        expect(row.starts_at.getTime()).toBeLessThanOrEqual(Date.now() + 90 * DAY);
        expect(localTime(row.starts_at.toISOString(), 'Europe/Budapest')).toBe('18:30');
      }

      // The daily job, twice, and on several "instances" at once: no duplicates.
      const job = app.get(SeriesService);
      await Promise.all([job.extendHorizons(), job.extendHorizons()]);
      await job.extendHorizons(new Date(Date.now() + 7 * DAY));
      const after = await sessionsOf(series.id);
      expect(new Set(after.map((r) => r.series_slot)).size).toBe(after.length);
      expect(after.length).toBeGreaterThanOrEqual(rows.length);
      expect(after.length).toBeLessThanOrEqual(rows.length + 2);

      const listed = SeriesList.parse((await request(http).get(`/v1/activities/${activityId}/series`).set(owner.auth).expect(200)).body);
      expect(listed.data.map((s) => s.id)).toContain(series.id);
    });

    it('edits regenerate untouched sessions; booked and hand-edited ones keep their time', async () => {
      const series = SeriesView.parse(
        (
          await request(http)
            .post(`/v1/activities/${activityId}/series`)
            .set(owner.auth)
            .send({ frequency: 'daily', interval: 2, startsOn: inDays(1).slice(0, 10), endsOn: inDays(21).slice(0, 10), localStartTime: '07:00', durationMinutes: 45, timezone: 'Europe/Budapest', capacity: 4 })
            .expect(201)
        ).body,
      );
      const before = await sessionsOf(series.id);
      expect(before.length).toBeGreaterThanOrEqual(9);
      const [booked, moved] = before;
      await pool.query('UPDATE activity_sessions SET reserved_count = 1 WHERE id = $1', [booked!.id]);
      const movedTo = new Date(moved!.starts_at.getTime() + 3_600_000).toISOString();
      await request(http).patch(`/v1/sessions/${moved!.id}`).set(owner.auth).send({ startsAt: movedTo, endsAt: new Date(Date.parse(movedTo) + 45 * 60_000).toISOString() }).expect(200);

      const updated = SeriesView.parse((await request(http).patch(`/v1/series/${series.id}`).set(owner.auth).send({ localStartTime: '19:15', capacity: 5 }).expect(200)).body);
      expect(updated).toMatchObject({ localStartTime: '19:15', capacity: 5 });
      const after = await sessionsOf(series.id);
      const ids = after.map((r) => r.id);
      expect(ids).toContain(booked!.id);
      expect(ids).toContain(moved!.id);
      // One session per slot: the moved and booked ones were not generated again.
      expect(new Set(after.map((r) => r.series_slot)).size).toBe(after.length);
      expect(after.length).toBe(before.length);
      for (const row of after) {
        if (row.id === booked!.id) expect(localTime(row.starts_at.toISOString(), 'Europe/Budapest')).toBe('07:00');
        else if (row.id === moved!.id) expect(row.starts_at.toISOString()).toBe(movedTo);
        else expect(localTime(row.starts_at.toISOString(), 'Europe/Budapest')).toBe('19:15');
      }

      await request(http).patch(`/v1/series/${series.id}`).set(owner.auth).send({ byWeekday: [1] }).expect(400);
      await request(http).patch(`/v1/series/${series.id}`).set(owner.auth).send({ endsOn: inDays(-30).slice(0, 10) }).expect(400);

      // Ending cancels future unbooked sessions (hand-edited included) and keeps booked ones.
      const ended = SeriesView.parse((await request(http).post(`/v1/series/${series.id}/end`).set(owner.auth).expect(200)).body);
      expect(ended.status).toBe('ended');
      const { rows: statuses } = await pool.query<{ id: string; status: string }>('SELECT id, status FROM activity_sessions WHERE series_id = $1', [series.id]);
      expect(statuses.filter((r) => r.status === 'scheduled').map((r) => r.id)).toEqual([booked!.id]);
      expect(statuses.filter((r) => r.status === 'cancelled')).toHaveLength(after.length - 1);
      // The daily job generates nothing more for an ended series.
      await app.get(SeriesService).extendHorizons(new Date(Date.now() + 30 * DAY));
      expect((await sessionsOf(series.id)).length).toBe(after.length);
      expect(problem(await request(http).post(`/v1/series/${series.id}/end`).set(owner.auth).expect(409)).code).toBe('SERIES_INVALID_STATE');
      expect(problem(await request(http).patch(`/v1/series/${series.id}`).set(owner.auth).send({ durationMinutes: 60 }).expect(409)).code).toBe('SERIES_INVALID_STATE');
    });

    it('the horizon job ends even when many series cannot generate (no capacity anywhere)', async () => {
      const { clubId } = await makeClub(owner);
      const bare = await createActivity(owner.auth, clubId, {}); // no default capacity
      await pool.query(
        `INSERT INTO activity_series (activity_id, frequency, by_weekday, starts_on, local_start_time, duration_minutes, timezone)
         SELECT $1, 'daily', '{}', current_date, '09:00', 60, 'Europe/Budapest' FROM generate_series(1, 120)`,
        [bare.id],
      );
      const job = app.get(SeriesService);
      const visited = await job.extendHorizons();
      expect(visited).toBeGreaterThanOrEqual(120);
      expect((await pool.query('SELECT 1 FROM activity_sessions WHERE activity_id = $1', [bare.id])).rowCount).toBe(0);
      await pool.query('DELETE FROM activities WHERE id = $1', [bare.id]);
    });

    it('validates rules and zones', async () => {
      const post = (body: Record<string, unknown>) =>
        request(http)
          .post(`/v1/activities/${activityId}/series`)
          .set(owner.auth)
          .send({ frequency: 'weekly', byWeekday: [1], startsOn: inDays(1).slice(0, 10), localStartTime: '10:00', durationMinutes: 60, timezone: 'Europe/Budapest', ...body });
      await post({ byWeekday: undefined }).expect(400);
      await post({ frequency: 'daily' }).expect(400);
      await post({ byWeekday: [1, 1] }).expect(400);
      await post({ localStartTime: '24:00' }).expect(400);
      await post({ endsOn: inDays(800).slice(0, 10) }).expect(400);
      expect(problem(await post({ timezone: 'Nowhere/Land' }).expect(422)).code).toBe('INVALID_TIMEZONE');
    });
  });

  // ---------------------------------------------------------------- discovery

  describe('discovery (BR-DSC-1..5)', () => {
    let owner: Account;
    let budapestClub: string;
    let climbing: string;
    let hiking: string;
    let choir: string;
    let hidden: string;

    const search = async (query: Record<string, string | string[]>) =>
      ActivitySearchPage.parse((await request(http).get('/v1/activities').query(query).expect(200)).body);

    beforeAll(async () => {
      await pool.query('TRUNCATE activities CASCADE');
      owner = await signUp();
      const bp = await makeClub(owner, { name: 'Budapest Bouldering Club', at: BUDAPEST });
      const db = await makeClub(owner, { name: 'Debrecen Singers', at: DEBRECEN, city: 'Debrecen' });
      budapestClub = bp.clubId;
      climbing = (await publishedActivity(owner.auth, bp.clubId, bp.locationId, { title: 'Bouldering basics', description: 'Climbing for beginners' }, 2)).activity.id;
      hiking = (await publishedActivity(owner.auth, bp.clubId, bp.locationId, { title: 'Buda hills hike', categoryId: OUTDOORS, price: { amountMinor: 0, currency: 'HUF' } }, 5)).activity.id;
      choir = (await publishedActivity(owner.auth, db.clubId, db.locationId, { title: 'Choir evening', categoryId: MUSIC, price: { amountMinor: 1500, currency: 'EUR' } }, 4)).activity.id;
      // Not discoverable: a draft, and a published activity whose club lost verification.
      await createActivity(owner.auth, bp.clubId, { title: 'Bouldering draft' });
      const unverified = await makeClub(owner, { name: 'Unverified Boulders' });
      hidden = (await publishedActivity(owner.auth, unverified.clubId, unverified.locationId, { title: 'Bouldering hidden' })).activity.id;
      await pool.query(`UPDATE clubs SET verification_status = 'unverified' WHERE id = $1`, [unverified.clubId]);
    });

    it('lists discoverable activities soonest first, with their next session', async () => {
      const page = await search({});
      expect(page.data.map((a) => a.id)).toEqual([climbing, choir, hiking]);
      expect(page.data[0]).toMatchObject({ club: { id: budapestClub, verified: true }, nextSession: { timezone: 'Europe/Budapest', availableSeats: 10 }, distanceKm: null });
      expect(page.data.map((a) => a.id)).not.toContain(hidden);
    });

    it('matches words by prefix, and treats query syntax as plain text', async () => {
      expect((await search({ q: 'bould' })).data.map((a) => a.id)).toEqual([climbing]);
      expect((await search({ q: 'CLIMB begin' })).data.map((a) => a.id)).toEqual([climbing]);
      expect((await search({ q: 'climbing choir' })).data).toEqual([]);
      for (const q of ['&|!():*<->', "o'brien & (x | !y)", 'bould:* | choir', '\\\\ :: ** <2>', '%_ ;-- DROP TABLE', 'ab\u0000cd']) {
        const res = await request(http).get('/v1/activities').query({ q });
        expect([200, 400], q).toContain(res.status);
      }
      expect((await search({ q: 'bould:* | choir' })).data.map((a) => a.id)).toEqual([]);
      expect((await search({ q: '&& !!' })).data).toEqual([]);
    });

    it('filters by category, price, availability, club and time; validates combinations', async () => {
      expect((await search({ categoryId: [OUTDOORS, MUSIC] })).data.map((a) => a.id)).toEqual([choir, hiking]);
      expect((await search({ categoryId: OUTDOORS })).data.map((a) => a.id)).toEqual([hiking]);
      expect((await search({ free: 'true' })).data.map((a) => a.id)).toEqual([hiking]);
      expect((await search({ free: 'false' })).data.map((a) => a.id)).toEqual([climbing, choir]);
      expect((await search({ priceMax: '2000', currency: 'eur' })).data.map((a) => a.id)).toEqual([choir]);
      expect((await search({ clubId: budapestClub })).data.map((a) => a.id)).toEqual([climbing, hiking]);
      expect((await search({ to: inDays(3) })).data.map((a) => a.id)).toEqual([climbing]);
      expect((await search({ from: inDays(4, 1) })).data.map((a) => a.id)).toEqual([hiking]);

      await pool.query('UPDATE activity_sessions SET reserved_count = capacity WHERE activity_id = $1', [climbing]);
      expect((await search({ hasAvailability: 'true' })).data.map((a) => a.id)).toEqual([choir, hiking]);
      await pool.query('UPDATE activity_sessions SET reserved_count = 0 WHERE activity_id = $1', [climbing]);

      for (const bad of [{ priceMax: '10' }, { lat: '47.5' }, { radiusKm: '5' }, { sort: 'distance' }, { from: inDays(3), to: inDays(2) }, { q: 'a' }, { categoryId: 'nope' }]) {
        await request(http).get('/v1/activities').query(bad).expect(400);
      }
    });

    it('searches near a point and sorts by distance', async () => {
      const near = await search({ lat: String(BUDAPEST.lat), lng: String(BUDAPEST.lng), radiusKm: '20' });
      expect(near.data.map((a) => a.id).sort()).toEqual([climbing, hiking].sort());
      expect(near.data.every((a) => a.distanceKm !== null && a.distanceKm < 1)).toBe(true);
      const wide = await search({ lat: String(BUDAPEST.lat), lng: String(BUDAPEST.lng), radiusKm: '100', sort: 'distance' });
      expect(wide.data).toHaveLength(2); // Debrecen is ~195 km away
      const all = await search({ lat: '47.515', lng: '20.334', radiusKm: '100', sort: 'distance' }); // between the two cities
      const distances = all.data.map((a) => a.distanceKm!);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
      expect(all.data.map((a) => a.id)).toContain(choir);
    });

    it('paginates both sorts exactly and binds cursors to their filters', async () => {
      for (const extra of [{}, { lat: '47.515', lng: '20.334', radiusKm: '100', sort: 'distance' }] as Record<string, string>[]) {
        const seen: string[] = [];
        let cursor: string | null = null;
        do {
          const page: ActivitySearchPage = await search({ ...extra, limit: '1', ...(cursor ? { cursor } : {}) });
          seen.push(...page.data.map((a) => a.id));
          cursor = page.page.nextCursor;
        } while (cursor);
        expect(new Set(seen).size).toBe(seen.length);
        expect(seen.length).toBe(3);
      }
      const first = await search({ limit: '1' });
      const res = await request(http).get('/v1/activities').query({ limit: '1', free: 'true', cursor: first.page.nextCursor! }).expect(400);
      expect(problem(res).code).toBe('INVALID_CURSOR');
    });

    it('hides activities of suspended clubs everywhere', async () => {
      await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [budapestClub]);
      try {
        expect((await search({})).data.map((a) => a.id)).toEqual([choir]);
        await request(http).get(`/v1/activities/${climbing}`).expect(404);
        await request(http).get(`/v1/activities/${climbing}`).set(owner.auth).expect(200); // staff still see it
      } finally {
        await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [budapestClub]);
      }
    });

    it('recommends by interests, then nearness, then soonest; explorers only', async () => {
      const explorer = await signUp('explorer');
      await request(http).get('/v1/activities/recommended').expect(401);
      await request(http).get('/v1/activities/recommended').set(owner.auth).expect(403);

      const plain = RecommendationList.parse((await request(http).get('/v1/activities/recommended').set(explorer.auth).expect(200)).body);
      expect(plain.data.map((a) => a.id)).toEqual([climbing, choir, hiking]);

      await pool.query('INSERT INTO user_interests (user_id, category_id) VALUES ($1, $2)', [explorer.id, MUSIC]);
      await pool.query('UPDATE user_profiles SET lat = $2, lng = $3 WHERE user_id = $1', [explorer.id, BUDAPEST.lat, BUDAPEST.lng]);
      const ranked = RecommendationList.parse((await request(http).get('/v1/activities/recommended?limit=2').set(explorer.auth).expect(200)).body);
      expect(ranked.data.map((a) => a.id)).toEqual([choir, climbing]); // interest first, then near and soonest
      expect(ranked.data[1]!.distanceKm).not.toBeNull();
    });

    it('near a point means the next session at a venue in range, even when an earlier one is elsewhere', async () => {
      const touring = await makeClub(owner, { name: 'Touring Choir', at: DEBRECEN, city: 'Debrecen' });
      const budapestVenue = LocationView.parse(
        (
          await request(http)
            .post(`/v1/clubs/${touring.clubId}/locations`)
            .set(owner.auth)
            .send({ name: 'Guest hall', addressLine1: 'Fő utca 2', city: 'Budapest', countryCode: 'HU', location: BUDAPEST })
            .expect(201)
        ).body,
      );
      const { activity } = await publishedActivity(owner.auth, touring.clubId, touring.locationId, { title: 'Touring choir', categoryId: MUSIC }, 1);
      const later = await addSession(owner.auth, activity.id, { startsAt: inDays(8), endsAt: inDays(8, 2), locationId: budapestVenue.id });
      try {
        const near = await search({ lat: String(BUDAPEST.lat), lng: String(BUDAPEST.lng), radiusKm: '20' });
        const hit = near.data.find((a) => a.id === activity.id);
        expect(hit).toMatchObject({ nextSession: { id: later.id }, location: { city: 'Budapest' } });
        expect(hit!.distanceKm).toBeLessThan(1);
        // Without a point, the next session is simply the soonest one (in Debrecen).
        const anywhere = (await search({ clubId: touring.clubId })).data[0]!;
        expect(anywhere.location?.city).toBe('Debrecen');
        expect(anywhere.nextSession.id).not.toBe(later.id);
      } finally {
        await request(http).post(`/v1/activities/${activity.id}/unpublish`).set(owner.auth).expect(200);
      }
    });

    it('searches clubs by words, category, place and verification', async () => {
      const clubs = async (query: Record<string, string | string[]>) =>
        ClubSearchPage.parse((await request(http).get('/v1/clubs').query(query).expect(200)).body).data.map((c) => c.name);
      expect(await clubs({ q: 'bould' })).toEqual(['Budapest Bouldering Club', 'Unverified Boulders']);
      expect(await clubs({ q: 'bould', verifiedOnly: 'true' })).toEqual(['Budapest Bouldering Club']);
      expect(await clubs({ categoryId: MUSIC })).toEqual(['Debrecen Singers']);
      expect(await clubs({ lat: String(DEBRECEN.lat), lng: String(DEBRECEN.lng), radiusKm: '10' })).toEqual(['Debrecen Singers', 'Touring Choir']);
      for (const q of ['&|!():*<->', "x' OR 1=1 --"]) expect([200, 400]).toContain((await request(http).get('/v1/clubs').query({ q })).status);

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: ClubSearchPage = ClubSearchPage.parse((await request(http).get('/v1/clubs').query({ limit: '1', ...(cursor ? { cursor } : {}) }).expect(200)).body);
        seen.push(...page.data.map((c) => c.id));
        cursor = page.page.nextCursor;
      } while (cursor);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.length).toBeGreaterThanOrEqual(3);
    });
  });
});
