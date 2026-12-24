import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  BlockedPage,
  ClubFollowView,
  FollowingPage,
  PersonPage,
  PersonView,
  ProblemDetails,
  RecommendationList,
  ReportReceipt,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { type Account, type Auth, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Social graph, blocks and reports (M7)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession } = fx;

  const person = async (displayName: string, profile: Record<string, unknown> = {}) => {
    const account = await signUp('explorer', displayName);
    if (Object.keys(profile).length) await request(http).patch('/v1/me').set(account.auth).send(profile).expect(200);
    return account;
  };
  const follow = (who: Account, target: string) => request(http).put(`/v1/users/${target}/follow`).set(who.auth);
  const block = (who: Account, target: string) => request(http).put(`/v1/users/${target}/block`).set(who.auth);
  const page = async (auth: Auth, path: string, query: Record<string, string> = {}) =>
    PersonPage.parse((await request(http).get(path).query(query).set(auth).expect(200)).body).data.map((p) => p.id);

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

  describe('people and follows (BR-SOC-1..3, Q-13)', () => {
    it('search finds explorers by name or username words, never by email, phone or city, and never club accounts', async () => {
      const zelda = await person('Zelda Moonwalker', { username: 'zelda.climbs', city: 'Szeged', phone: '+36309990000' });
      await signUp('club', 'Zelda Club Owner');
      const viewer = await person('Viewer');
      const search = (q: string) => page(viewer.auth, '/v1/users', { q });
      expect(await search('zel')).toEqual([zelda.id]);
      expect(await search('MOONW')).toEqual([zelda.id]);
      expect(await search('climbs')).toEqual([zelda.id]);
      expect(await search('zelda.climbs')).toEqual([zelda.id]);
      expect(await search('Szeged')).toEqual([]);
      expect(await search('36309990000')).toEqual([]);
      expect(await search(zelda.email.split('@')[0]!)).toEqual([]);
      for (const q of ['&|!():*<->', "o'brien", '%_%']) expect([200, 400]).toContain((await request(http).get('/v1/users').query({ q }).set(viewer.auth)).status);
      await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [zelda.id]);
      expect(await search('zelda')).toEqual([]);
      await request(http).get(`/v1/users/${zelda.id}`).set(viewer.auth).expect(404);
      await pool.query(`UPDATE users SET status = 'active' WHERE id = $1`, [zelda.id]);
    });

    it('profiles show public fields only, with counts and the relationship', async () => {
      const [ann, bob, cid] = [await person('Ann', { username: 'ann.a', bio: 'Climber', city: 'Pécs', phone: '+36301112222' }), await person('Bob'), await person('Cid')];
      await follow(bob, ann.id).expect(204);
      await follow(bob, ann.id).expect(204); // idempotent
      await follow(ann, bob.id).expect(204);
      await follow(cid, ann.id).expect(204);
      const view = PersonView.parse((await request(http).get(`/v1/users/${ann.id}`).set(bob.auth).expect(200)).body);
      expect(view).toMatchObject({ id: ann.id, displayName: 'Ann', username: 'ann.a', bio: 'Climber', followerCount: 2, followingCount: 1, viewer: { following: true, followsYou: true, self: false } });
      const raw = JSON.stringify((await request(http).get(`/v1/users/${ann.id}`).set(bob.auth)).body);
      expect(raw).not.toMatch(/Pécs|36301112222|dateOfBirth|example\.com|city|phone/);
      expect(PersonView.parse((await request(http).get(`/v1/users/${ann.id}`).set(ann.auth).expect(200)).body).viewer.self).toBe(true);

      expect(problem(await follow(ann, ann.id).expect(422)).code).toBe('CANNOT_FOLLOW_SELF');
      const clubAccount = await signUp('club');
      await follow(clubAccount, ann.id).expect(403); // BR-CLB-8
      await follow(ann, clubAccount.id).expect(404); // only explorers are people here
      await request(http).get(`/v1/users/${clubAccount.id}`).set(ann.auth).expect(404);
      await follow(ann, randomUUID()).expect(404);
      await request(http).delete(`/v1/users/${cid.id}/follow`).set(ann.auth).expect(204); // idempotent
      await request(http).put(`/v1/users/${ann.id}/follow`).expect(401);

      expect(await page(bob.auth, `/v1/users/${ann.id}/followers`)).toEqual([cid.id, bob.id]);
      const following = FollowingPage.parse((await request(http).get(`/v1/users/${bob.id}/following`).set(cid.auth).expect(200)).body);
      expect(following.data.map((f) => [f.type, f.person?.id])).toEqual([['person', ann.id]]);
      expect(await page(bob.auth, '/v1/me/friends')).toEqual([ann.id]);
      expect(await page(cid.auth, `/v1/users/${bob.id}/mutual-connections`)).toEqual([ann.id]);
      await request(http).get('/v1/me/friends').set(clubAccount.auth).expect(403);
    });

    it('club follows: idempotent, mutable mute, not for club accounts; staff with analytics.view see followers', async () => {
      const owner = await signUp('club');
      const noPerm = await signUp('club');
      const club = await makeClub(owner);
      await fx.addManager(owner, club.clubId, noPerm, ['bookings.manage']);
      const [fan, other] = [await person('Fan'), await person('Other')];
      const first = ClubFollowView.parse((await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200)).body);
      expect(first).toMatchObject({ clubId: club.clubId, muted: false });
      expect(problem(await request(http).patch(`/v1/clubs/${club.clubId}/follow`).set(other.auth).send({ muted: true }).expect(409)).code).toBe('NOT_FOLLOWING');
      const muted = ClubFollowView.parse((await request(http).patch(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).send({ muted: true }).expect(200)).body);
      expect(muted.muted).toBe(true);
      expect(ClubFollowView.parse((await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200)).body).muted).toBe(true); // keeps the mute
      await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(owner.auth).expect(403);
      await request(http).put(`/v1/clubs/${randomUUID()}/follow`).set(fan.auth).expect(404);

      const ownList = FollowingPage.parse((await request(http).get(`/v1/users/${fan.id}/following`).query({ type: 'club' }).set(fan.auth).expect(200)).body);
      expect(ownList.data[0]).toMatchObject({ type: 'club', club: { id: club.clubId, muted: true } });
      const theirView = FollowingPage.parse((await request(http).get(`/v1/users/${fan.id}/following`).query({ type: 'club' }).set(other.auth).expect(200)).body);
      expect(theirView.data[0]!.club!.muted).toBeNull();

      expect(await page(owner.auth, `/v1/clubs/${club.clubId}/followers`)).toEqual([fan.id]);
      await request(http).get(`/v1/clubs/${club.clubId}/followers`).set(noPerm.auth).expect(403);
      await request(http).get(`/v1/clubs/${club.clubId}/followers`).set(fan.auth).expect(403);
      await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]);
      await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(other.auth).expect(404);
      await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);
      await request(http).delete(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(204);
      await request(http).delete(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(204);
    });

    it('recommendations favour followed clubs that are not muted', async () => {
      const ownerA = await signUp('club');
      const ownerB = await signUp('club');
      const [clubA, clubB] = [await makeClub(ownerA), await makeClub(ownerB)];
      const early = await makeSession(ownerA, clubA, { startsInHours: 30 });
      const late = await makeSession(ownerB, clubB, { startsInHours: 60 });
      const fan = await person('Recommended');
      const order = async () => {
        const ids = RecommendationList.parse((await request(http).get('/v1/activities/recommended?limit=50').set(fan.auth).expect(200)).body).data.map((a) => a.id);
        return [ids.indexOf(early.activityId), ids.indexOf(late.activityId)];
      };
      const [e0, l0] = await order();
      expect(e0).toBeLessThan(l0); // soonest first without follows
      await request(http).put(`/v1/clubs/${clubB.clubId}/follow`).set(fan.auth).expect(200);
      const [e1, l1] = await order();
      expect(l1).toBeLessThan(e1);
      await request(http).patch(`/v1/clubs/${clubB.clubId}/follow`).set(fan.auth).send({ muted: true }).expect(200);
      const [e2, l2] = await order();
      expect(e2).toBeLessThan(l2);
    });
  });

  describe('pagination of the new cursors', () => {
    const walk = async (auth: Auth, path: string, query: Record<string, string>, ids: (body: unknown) => string[]) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await request(http).get(path).query({ ...query, limit: '1', ...(cursor ? { cursor } : {}) }).set(auth).expect(200);
        seen.push(...ids(res.body));
        cursor = (res.body as { page: { nextCursor: string | null } }).page.nextCursor;
      } while (cursor);
      return seen;
    };
    const personIds = (body: unknown) => PersonPage.parse(body).data.map((p) => p.id);

    it('search (same names), friends, followers and followed clubs page without repeats or gaps', async () => {
      const twins = [await person('Twin Pager'), await person('Twin Pager'), await person('Twin Pager')];
      const viewer = await person('Pager viewer');
      const found = await walk(viewer.auth, '/v1/users', { q: 'twin pager' }, personIds);
      expect(found.sort()).toEqual(twins.map((t) => t.id).sort());

      for (const twin of twins) {
        await follow(viewer, twin.id).expect(204);
        await follow(twin, viewer.id).expect(204);
      }
      expect((await walk(viewer.auth, '/v1/me/friends', {}, personIds)).sort()).toEqual(twins.map((t) => t.id).sort());
      expect((await walk(twins[0]!.auth, `/v1/users/${viewer.id}/followers`, {}, personIds)).sort()).toEqual(twins.map((t) => t.id).sort());

      const clubs = [];
      for (let i = 0; i < 3; i++) {
        const club = await makeClub(await signUp('club'));
        await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(viewer.auth).expect(200);
        clubs.push(club.clubId);
      }
      const followed = await walk(viewer.auth, `/v1/users/${viewer.id}/following`, { type: 'club' }, (body) => FollowingPage.parse(body).data.map((f) => f.club!.id));
      expect(followed.sort()).toEqual(clubs.sort());
    });
  });

  describe('blocks (BR-SAF-1)', () => {
    it('a follower who blocked a staff account is hidden from that account’s club follower list only', async () => {
      const owner = await signUp('club');
      const analyst = await signUp('club');
      const club = await makeClub(owner);
      await fx.addManager(owner, club.clubId, analyst, ['analytics.view']);
      const fan = await person('Private fan');
      await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200);
      await block(fan, owner.id).expect(204);
      expect(await page(owner.auth, `/v1/clubs/${club.clubId}/followers`)).toEqual([]);
      expect(await page(analyst.auth, `/v1/clubs/${club.clubId}/followers`)).toEqual([fan.id]);
    });

    it('a blocked pair is invisible to each other on every route, avatars included', async () => {
      const [victim, harasser, friend] = [await person('Victim Vera', { username: 'vera.v' }), await person('Harasser Hal', { username: 'hal.h' }), await person('Friend Fay')];
      // Hal's approved avatar.
      const avatar = await pool.query<{ id: string }>(
        `INSERT INTO media (owner_user_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
         VALUES ($1, 'avatar', 'image', 'image/png', 100, 'media/' || gen_random_uuid(), 'approved', now()) RETURNING id`,
        [harasser.id],
      );
      await pool.query('UPDATE user_profiles SET avatar_media_id = $2 WHERE user_id = $1', [harasser.id, avatar.rows[0]!.id]);
      await request(http).get(`/v1/media/${avatar.rows[0]!.id}`).set(victim.auth).expect(200);

      await follow(harasser, victim.id).expect(204);
      await follow(victim, harasser.id).expect(204);
      await follow(victim, friend.id).expect(204);
      await follow(harasser, friend.id).expect(204);
      await block(victim, harasser.id).expect(204);
      await block(victim, harasser.id).expect(204); // idempotent
      expect((await pool.query('SELECT count(*)::int AS n FROM user_follows WHERE follower_id IN ($1, $2) AND followee_id IN ($1, $2)', [victim.id, harasser.id])).rows[0].n).toBe(0);

      for (const [a, b] of [
        [victim, harasser],
        [harasser, victim],
      ] as const) {
        await request(http).get(`/v1/users/${b.id}`).set(a.auth).expect(404);
        expect(problem(await follow(a, b.id).expect(404)).code).toBe('NOT_FOUND');
        await request(http).get(`/v1/users/${b.id}/followers`).set(a.auth).expect(404);
        await request(http).get(`/v1/users/${b.id}/following`).set(a.auth).expect(404);
        await request(http).get(`/v1/users/${b.id}/mutual-connections`).set(a.auth).expect(404);
        expect(await page(a.auth, '/v1/users', { q: b === harasser ? 'hal' : 'vera' })).toEqual([]);
        expect(await page(a.auth, `/v1/users/${friend.id}/followers`)).not.toContain(b.id);
      }
      // Counts match the lists the viewer can see.
      const fayForVictim = PersonView.parse((await request(http).get(`/v1/users/${friend.id}`).set(victim.auth).expect(200)).body);
      expect(fayForVictim.followerCount).toBe(1);
      const fayForStranger = PersonView.parse((await request(http).get(`/v1/users/${friend.id}`).set((await person('Stranger')).auth).expect(200)).body);
      expect(fayForStranger.followerCount).toBe(2);
      // The avatar is gone between them (both directions), and stays public to anyone else.
      await request(http).get(`/v1/media/${avatar.rows[0]!.id}`).set(victim.auth).expect(404);
      await request(http).get(`/v1/media/${avatar.rows[0]!.id}`).set(friend.auth).expect(200);

      // Blocking back answers the same; unblocking does not restore follows.
      await block(harasser, victim.id).expect(204);
      const blocked = BlockedPage.parse((await request(http).get('/v1/me/blocks').set(victim.auth).expect(200)).body);
      expect(blocked.data.map((b) => b.id)).toEqual([harasser.id]);
      await request(http).delete(`/v1/users/${harasser.id}/block`).set(victim.auth).expect(204);
      await request(http).delete(`/v1/users/${victim.id}/block`).set(harasser.auth).expect(204);
      await request(http).get(`/v1/users/${harasser.id}`).set(victim.auth).expect(200);
      expect(PersonView.parse((await request(http).get(`/v1/users/${harasser.id}`).set(victim.auth).expect(200)).body).viewer.following).toBe(false);

      expect(problem(await block(victim, victim.id).expect(422)).code).toBe('CANNOT_BLOCK_SELF');
      await block(victim, randomUUID()).expect(404);
      const clubAccount = await signUp('club');
      await block(victim, clubAccount.id).expect(204); // club accounts are people too for blocking
      const admin = await person('Admin');
      await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
      await block(victim, admin.id).expect(404);
    });

    it('follow and block racing on one pair never leave a follow across a block (20 rounds)', async () => {
      for (let round = 0; round < 20; round++) {
        const [a, b] = [await person(`Racer A${round}`), await person(`Racer B${round}`)];
        const [f, k] = await Promise.all([follow(a, b.id), block(b, a.id)]);
        expect([204, 404]).toContain(f.status);
        expect(k.status).toBe(204);
        const { rows } = await pool.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM user_follows WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)',
          [a.id, b.id],
        );
        expect(rows[0]!.n).toBe(0);
      }
    });
  });

  describe('reports (BR-SAF-2..4)', () => {
    it('reports go to the admin queue; blocking does not prevent reporting; duplicates and self are refused', async () => {
      const [reporter, target] = [await person('Reporter'), await person('Reported')];
      await block(reporter, target.id).expect(204);
      const report = (body: Record<string, unknown>) => request(http).post('/v1/reports').set(reporter.auth).send({ reason: 'harassment', ...body });
      const receipt = ReportReceipt.parse((await report({ targetType: 'user', targetId: target.id }).expect(201)).body);
      expect(receipt).toMatchObject({ status: 'escalated', targetType: 'user' });
      expect(problem(await report({ targetType: 'user', targetId: target.id }).expect(409)).code).toBe('ALREADY_REPORTED');
      expect(problem(await report({ targetType: 'user', targetId: reporter.id }).expect(422)).code).toBe('CANNOT_REPORT_SELF');
      await report({ targetType: 'user', targetId: randomUUID() }).expect(404);
      await report({ targetType: 'post', targetId: randomUUID() }).expect(404); // posts arrive in M9
      await report({ targetType: 'user', targetId: target.id, reason: 'other' }).expect(400); // details required
      await report({ targetType: 'user', targetId: target.id, reason: 'not-a-reason' }).expect(400);

      // A blocked user's avatar stays reportable.
      const avatar = await pool.query<{ id: string }>(
        `INSERT INTO media (owner_user_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
         VALUES ($1, 'avatar', 'image', 'image/png', 100, 'media/' || gen_random_uuid(), 'approved', now()) RETURNING id`,
        [target.id],
      );
      await report({ targetType: 'media', targetId: avatar.rows[0]!.id, reason: 'sexual_content' }).expect(201);

      // Clubs and activities: reportable when public, and never scoped to the club (BR-SAF-4).
      const owner = await signUp('club');
      const club = await makeClub(owner);
      const { activityId } = await makeSession(owner, club);
      await report({ targetType: 'club', targetId: club.clubId, reason: 'scam' }).expect(201);
      await report({ targetType: 'activity', targetId: activityId, reason: 'spam' }).expect(201);
      const draft = await pool.query<{ id: string }>(`INSERT INTO activities (club_id, category_id, title) SELECT $1, id, 'Secret draft' FROM categories LIMIT 1 RETURNING id`, [club.clubId]);
      await report({ targetType: 'activity', targetId: draft.rows[0]!.id }).expect(404);
      const scoped = await pool.query('SELECT count(*)::int AS n FROM reports WHERE club_id IS NOT NULL');
      expect(scoped.rows[0].n).toBe(0);
      await request(http).post('/v1/reports').send({ targetType: 'user', targetId: target.id, reason: 'spam' }).expect(401);
    });

    it('reports are rate-limited per account', async () => {
      const limited = await createTestApp({ REPORT_RATE_LIMIT_PER_HOUR: '1' });
      try {
        const reporter = await person('Busy reporter');
        const [x, y] = [await person('X'), await person('Y')];
        const send = (id: string) => request(limited.getHttpServer()).post('/v1/reports').set(reporter.auth).send({ targetType: 'user', targetId: id, reason: 'spam' });
        await send(x.id).expect(201);
        expect(problem(await send(y.id).expect(429)).code).toBe('RATE_LIMITED');
      } finally {
        await limited.close();
      }
    });
  });

  it('anonymization removes follows and blocks both ways and keeps reports', async () => {
    const owner = await signUp('club');
    const club = await makeClub(owner);
    const [leaver, other] = [await person('Leaving Lou'), await person('Staying Sam')];
    await follow(leaver, other.id).expect(204);
    await follow(other, leaver.id).expect(204);
    await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(leaver.auth).expect(200);
    const third = await person('Third');
    await block(third, leaver.id).expect(204);
    await block(leaver, other.id).expect(204);
    await request(http).post('/v1/reports').set(leaver.auth).send({ targetType: 'user', targetId: third.id, reason: 'spam' }).expect(201);
    await request(http).post('/v1/reports').set(third.auth).send({ targetType: 'user', targetId: leaver.id, reason: 'spam' }).expect(201);

    await request(http).post('/v1/me/deletion').set(leaver.auth).send({ password: PASSWORD }).expect(200);
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [leaver.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    const { rows } = await pool.query(
      `SELECT (SELECT count(*)::int FROM user_follows WHERE follower_id = $1 OR followee_id = $1) AS follows,
              (SELECT count(*)::int FROM club_follows WHERE user_id = $1) AS club_follows,
              (SELECT count(*)::int FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1) AS blocks,
              (SELECT count(*)::int FROM reports WHERE reporter_user_id = $1 OR target_id = $1) AS reports`,
      [leaver.id],
    );
    expect(rows[0]).toEqual({ follows: 0, club_follows: 0, blocks: 0, reports: 2 });
  });
});
