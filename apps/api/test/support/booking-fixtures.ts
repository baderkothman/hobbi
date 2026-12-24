import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { InMemoryMailTransport } from '@nestjs/mail';
import { ActivitySessionView, ActivityView, AuthResponse, ClubView, LocationView } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';

export const PASSWORD = 'correct-horse-battery';
export const DAY = 86_400_000;
export const HOUR = 3_600_000;
export const SPORTS = '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01';

export type Auth = Record<string, string>;
export interface Account {
  id: string;
  email: string;
  auth: Auth;
}

/** An instant `hours` from now: relative dates only, so suites never go stale. */
export const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

/** Helpers bound to one test app: accounts, a bookable club, sessions, and the seat invariant. */
export function bookingFixtures(get: () => { http: ReturnType<NestExpressApplication['getHttpServer']>; pool: Pool; mail: InMemoryMailTransport }) {
  const signUp = async (accountType: 'explorer' | 'club' = 'explorer', displayName = 'Alex'): Promise<Account> => {
    const email = `bk-${randomUUID().slice(0, 12)}@example.com`;
    const res = await request(get().http)
      .post('/v1/auth/register')
      .send({ accountType, email, password: PASSWORD, displayName, dateOfBirth: '1990-03-04', client: 'native' })
      .expect(201);
    const body = AuthResponse.parse(res.body);
    return { id: body.user.id, email, auth: { Authorization: `Bearer ${body.tokens!.accessToken}` } };
  };

  /** A verified club with an active subscription (set directly: M3 covers those flows) and one location. */
  const makeClub = async (owner: Account) => {
    const { http, pool } = get();
    const club = ClubView.parse((await request(http).post('/v1/clubs').set(owner.auth).send({ name: `Club ${randomUUID().slice(0, 6)}` }).expect(201)).body);
    await pool.query(`UPDATE clubs SET verification_status = 'verified' WHERE id = $1`, [club.id]);
    await pool.query(`UPDATE club_subscriptions SET status = 'active', current_period_end = now() + interval '30 days' WHERE club_id = $1`, [club.id]);
    const location = LocationView.parse(
      (
        await request(http)
          .post(`/v1/clubs/${club.id}/locations`)
          .set(owner.auth)
          .send({ name: 'Wall', addressLine1: 'Fő utca 1', city: 'Budapest', countryCode: 'HU', location: { lat: 47.4979, lng: 19.0402 } })
          .expect(201)
      ).body,
    );
    return { clubId: club.id, locationId: location.id };
  };

  /** A published activity with one session `startsInHours` from now, of `capacity` seats. */
  const makeSession = async (
    owner: Account,
    club: { clubId: string; locationId: string },
    options: { capacity?: number; startsInHours?: number; title?: string; categoryId?: string } = {},
  ) => {
    const { http } = get();
    const activity = ActivityView.parse(
      (
        await request(http)
          .post(`/v1/clubs/${club.clubId}/activities`)
          .set(owner.auth)
          .send({
            title: options.title ?? 'Bouldering night',
            categoryId: options.categoryId ?? SPORTS,
            locationId: club.locationId,
            price: { amountMinor: 2000, currency: 'HUF' },
            defaultCapacity: options.capacity ?? 5,
          })
          .expect(201)
      ).body,
    );
    const start = options.startsInHours ?? 48;
    const session = ActivitySessionView.parse(
      (
        await request(http)
          .post(`/v1/activities/${activity.id}/sessions`)
          .set(owner.auth)
          .send({ startsAt: inHours(start), endsAt: inHours(start + 2), timezone: 'Europe/Budapest' })
          .expect(201)
      ).body,
    );
    await request(http).post(`/v1/activities/${activity.id}/publish`).set(owner.auth).expect(200);
    return { activityId: activity.id, sessionId: session.id };
  };

  const addManager = async (owner: Account, clubId: string, account: Account, permissions: string[]) => {
    const { http, mail } = get();
    await request(http).post(`/v1/clubs/${clubId}/manager-invitations`).set(owner.auth).send({ email: account.email, permissions }).expect(201);
    const token = mail.mails.filter((m) => m.to.some((a) => a.address === account.email)).at(-1)!.link(/club-invitations/).searchParams.get('token')!;
    await request(http).post('/v1/manager-invitations/accept').set(account.auth).send({ token }).expect(200);
  };

  const book = (explorer: Account, sessionId: string, body: Record<string, unknown> = {}) =>
    request(get().http).post(`/v1/sessions/${sessionId}/bookings`).set(explorer.auth).send(body);

  /**
   * DATABASE_DESIGN §8 invariant, for every session: reserved = pending + approved + offered,
   * and never above capacity. Returns the offending sessions (expected: none).
   */
  const reconcile = async () =>
    (
      await get().pool.query(`
        SELECT s.id, s.capacity, s.reserved_count,
               (SELECT count(*) FROM bookings b WHERE b.session_id = s.id AND b.status IN ('pending', 'approved'))
             + (SELECT count(*) FROM waitlist_entries w WHERE w.session_id = s.id AND w.status = 'offered') AS held
        FROM activity_sessions s`)
    ).rows.filter((r: { capacity: number; reserved_count: number; held: string }) => r.reserved_count !== Number(r.held) || r.reserved_count > r.capacity);

  const seats = async (sessionId: string) =>
    (await get().pool.query<{ reserved_count: number; capacity: number }>('SELECT reserved_count, capacity FROM activity_sessions WHERE id = $1', [sessionId])).rows[0]!;

  return { signUp, makeClub, makeSession, addManager, book, reconcile, seats };
}
