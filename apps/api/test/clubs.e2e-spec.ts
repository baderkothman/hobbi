import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  AdminSubscriptionPage,
  AdminVerificationRequestPage,
  AdminVerificationRequestView,
  AuthResponse,
  ClubDashboard,
  ClubList,
  ClubView,
  InitiateUploadResponse,
  InvitationView,
  LocationList,
  LocationView,
  ManagerList,
  MediaView,
  ProblemDetails,
  SubscriptionView,
  VerificationStatusView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { fixtures } from './support/media-fixtures.js';
import { createTestApp } from './support/test-app.js';

const PASSWORD = 'correct-horse-battery';
const ALL = ['club.profile', 'activities.manage', 'bookings.manage', 'community.moderate', 'messaging', 'campaigns.manage', 'analytics.view', 'exports.download'];
const LOCATION = { name: 'Main gym', addressLine1: 'Váci út 1', city: 'Budapest', countryCode: 'hu', location: { lat: 47.5136, lng: 19.0574 } };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

type Auth = Record<string, string>;
interface Account {
  id: string;
  email: string;
  auth: Auth;
}

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Clubs, staff, verification and subscriptions (M3)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let admin: Account;

  const signUp = async (accountType: 'explorer' | 'club' = 'club', email = `clubs-${randomUUID().slice(0, 8)}@example.com`): Promise<Account> => {
    const res = await request(http)
      .post('/v1/auth/register')
      .send({ accountType, email, password: PASSWORD, displayName: 'Dana', dateOfBirth: '1985-02-14', client: 'native' })
      .expect(201);
    const body = AuthResponse.parse(res.body);
    return { id: body.user.id, email, auth: { Authorization: `Bearer ${body.tokens!.accessToken}` } };
  };

  const register = async (owner: Account, body: Record<string, unknown> = {}) =>
    ClubView.parse((await request(http).post('/v1/clubs').set(owner.auth).send({ name: 'Riverside Rowing', ...body }).expect(201)).body);

  /** Invites `email` with `permissions` and accepts it as `account`; returns the token's mail. */
  const addManager = async (owner: Account, clubId: string, account: Account, permissions: string[]) => {
    await request(http).post(`/v1/clubs/${clubId}/manager-invitations`).set(owner.auth).send({ email: account.email, permissions }).expect(201);
    const token = mail.mails.filter((m) => m.to.some((a) => a.address === account.email)).at(-1)!.link(/club-invitations/).searchParams.get('token')!;
    await request(http).post('/v1/manager-invitations/accept').set(account.auth).send({ token }).expect(200);
  };

  const upload = async (auth: Auth, body: Record<string, unknown>, bytes: Buffer) => {
    const started = InitiateUploadResponse.parse((await request(http).post('/v1/media/uploads').set(auth).send({ ...body, sizeBytes: bytes.length }).expect(201)).body);
    await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(bytes) });
    return MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(auth).expect(200)).body);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    admin = await signUp('explorer');
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await app.close();
  });

  // ------------------------------------------------------------------ the sweep

  describe('authorization sweep: every club-scoped route × every role', () => {
    const roles = ['anonymous', 'explorer', 'otherOwner', 'managerNoPerm', 'managerAllPerm', 'owner', 'removedManager'] as const;
    type Role = (typeof roles)[number];
    let who: Record<Role, Auth>;
    let clubId: string;
    let managerNoPermId: string;

    beforeAll(async () => {
      const owner = await signUp();
      const otherOwner = await signUp();
      const noPerm = await signUp();
      const allPerm = await signUp();
      const removed = await signUp();
      const explorer = await signUp('explorer');
      clubId = (await register(owner, { name: 'Sweep Club' })).id;
      await register(otherOwner, { name: 'Other Club' });
      await addManager(owner, clubId, noPerm, []);
      await addManager(owner, clubId, allPerm, ALL);
      await addManager(owner, clubId, removed, ALL);
      await request(http).delete(`/v1/clubs/${clubId}/managers/${removed.id}`).set(owner.auth).expect(204);
      managerNoPermId = noPerm.id;
      who = {
        anonymous: {},
        explorer: explorer.auth,
        otherOwner: otherOwner.auth,
        managerNoPerm: noPerm.auth,
        managerAllPerm: allPerm.auth,
        owner: owner.auth,
        removedManager: removed.auth,
      };
    });

    type Need = 'public' | 'any' | 'owner' | 'perm';
    const routes: Array<{ name: string; need: Need; call: (auth: Auth) => request.Test; ok: number }> = [
      { name: 'GET club', need: 'public', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}`).set(a) },
      { name: 'GET locations', need: 'public', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/locations`).set(a) },
      { name: 'PATCH profile', need: 'perm', ok: 200, call: (a) => request(http).patch(`/v1/clubs/${clubId}`).set(a).send({ description: 'Updated' }) },
      { name: 'GET dashboard', need: 'any', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/dashboard`).set(a) },
      { name: 'POST location', need: 'perm', ok: 201, call: (a) => request(http).post(`/v1/clubs/${clubId}/locations`).set(a).send(LOCATION) },
      { name: 'GET settings', need: 'perm', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/settings`).set(a) },
      { name: 'PATCH settings', need: 'perm', ok: 200, call: (a) => request(http).patch(`/v1/clubs/${clubId}/settings`).set(a).send({ membershipMode: 'approval' }) },
      { name: 'GET managers', need: 'any', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/managers`).set(a) },
      { name: 'PATCH manager permissions', need: 'owner', ok: 200, call: (a) => request(http).patch(`/v1/clubs/${clubId}/managers/${managerNoPermId}`).set(a).send({ permissions: [] }) },
      { name: 'GET invitations', need: 'owner', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/manager-invitations`).set(a) },
      { name: 'GET subscription', need: 'owner', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/subscription`).set(a) },
      { name: 'GET verification', need: 'owner', ok: 200, call: (a) => request(http).get(`/v1/clubs/${clubId}/verification`).set(a) },
      { name: 'POST club_logo upload', need: 'perm', ok: 201, call: (a) => request(http).post('/v1/media/uploads').set(a).send({ purpose: 'club_logo', contentType: 'image/png', sizeBytes: 100, clubId }) },
      { name: 'POST verification_document upload', need: 'owner', ok: 201, call: (a) => request(http).post('/v1/media/uploads').set(a).send({ purpose: 'verification_document', contentType: 'application/pdf', sizeBytes: 100, clubId }) },
    ];

    const expected = (role: Role, need: Need, ok: number): number => {
      if (need === 'public') return ok;
      if (role === 'anonymous') return 401;
      if (role === 'owner') return ok;
      if (role === 'managerAllPerm') return need === 'owner' ? 403 : ok;
      if (role === 'managerNoPerm') return need === 'any' ? ok : 403;
      return 403; // explorer, another club's owner, a removed manager
    };

    for (const route of routes) {
      it(route.name, async () => {
        const actual: Record<string, number> = {};
        const want: Record<string, number> = {};
        for (const role of roles) {
          actual[role] = (await route.call(who[role])).status;
          want[role] = expected(role, route.need, route.ok);
        }
        expect(actual).toEqual(want);
      });
    }

    it('GET a pending club logo: staff with club.profile only (404 for everyone else, anonymous included)', async () => {
      const logo = await upload(who.managerAllPerm, { purpose: 'club_logo', contentType: 'image/png', clubId }, fixtures.png(64, 64));
      const want: Record<Role, number> = {
        anonymous: 404,
        explorer: 404,
        otherOwner: 404,
        managerNoPerm: 404,
        managerAllPerm: 200,
        owner: 200,
        removedManager: 404,
      };
      const actual: Record<string, number> = {};
      for (const role of roles) actual[role] = (await request(http).get(`/v1/media/${logo.id}`).set(who[role])).status;
      expect(actual).toEqual(want);
    });

    it('unknown clubs answer 404 to everyone, staff included', async () => {
      const missing = randomUUID();
      for (const auth of [who.owner, who.managerAllPerm, who.explorer, who.anonymous]) {
        expect((await request(http).get(`/v1/clubs/${missing}`).set(auth)).status).toBe(404);
      }
      expect((await request(http).patch(`/v1/clubs/${missing}`).set(who.owner).send({ description: 'x' })).status).toBe(404);
    });
  });

  // ------------------------------------------------------------------- flows

  describe('registration and profile', () => {
    it('only club accounts register; slugs are derived, unique, and explicit clashes are refused', async () => {
      const explorer = await signUp('explorer');
      await request(http).post('/v1/clubs').set(explorer.auth).send({ name: 'Nope' }).expect(403);

      const owner = await signUp();
      const first = await register(owner, { name: 'Café Élan Runners' });
      expect(first).toMatchObject({ slug: 'cafe-elan-runners', verified: false, viewer: { role: 'owner', permissions: ALL } });
      const second = await register(owner, { name: 'Café Élan Runners' });
      expect(second.slug).toBe('cafe-elan-runners-2');
      const clash = await request(http).post('/v1/clubs').set(owner.auth).send({ name: 'Another', slug: 'cafe-elan-runners' }).expect(409);
      expect(problem(clash).code).toBe('CLUB_SLUG_TAKEN');

      const mine = ClubList.parse((await request(http).get('/v1/me/clubs').set(owner.auth).expect(200)).body);
      expect(mine.data.map((c) => c.slug).sort()).toEqual(['cafe-elan-runners', 'cafe-elan-runners-2']);
      const { rows } = await pool.query(`SELECT s.status, cs.membership_mode FROM club_subscriptions s JOIN club_settings cs USING (club_id) WHERE club_id = $1`, [first.id]);
      expect(rows[0]).toEqual({ status: 'inactive', membership_mode: 'approval' });
    });

    it('club logo: staff upload, pending is staff-only, public after approval; foreign media is refused', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const logo = await upload(owner.auth, { purpose: 'club_logo', contentType: 'image/png', clubId: club.id }, fixtures.png(256, 256));
      expect(logo.status).toBe('pending_moderation');
      const updated = ClubView.parse((await request(http).patch(`/v1/clubs/${club.id}`).set(owner.auth).send({ logoMediaId: logo.id }).expect(200)).body);
      expect(updated.logo).toMatchObject({ mediaId: logo.id, status: 'pending_moderation' });
      expect(ClubView.parse((await request(http).get(`/v1/clubs/${club.id}`).expect(200)).body).logo).toBeNull();

      const caseId = (await pool.query(`SELECT id FROM moderation_cases WHERE media_id = $1`, [logo.id])).rows[0].id;
      await request(http).post(`/v1/admin/moderation-cases/${caseId}/approve`).set(admin.auth).expect(200);
      const publicView = ClubView.parse((await request(http).get(`/v1/clubs/${club.id}`).expect(200)).body);
      expect(publicView.logo).toMatchObject({ status: 'approved' });
      expect((await fetch(publicView.logo!.url!)).status).toBe(200);
      expect(publicView.viewer).toBeNull();

      const otherClub = await register(await signUp());
      const res = await request(http).patch(`/v1/clubs/${otherClub.id}`).set(owner.auth).send({ logoMediaId: logo.id }).expect(403);
      expect(problem(res).code).toBe('FORBIDDEN');
      const own2 = await register(owner);
      const wrong = await request(http).patch(`/v1/clubs/${own2.id}`).set(owner.auth).send({ logoMediaId: logo.id }).expect(422);
      expect(problem(wrong).code).toBe('INVALID_CLUB_MEDIA');
    });

    it('club media follows the club role, not the uploader: a removed manager loses it, the owner keeps control', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const manager = await signUp();
      await addManager(owner, club.id, manager, ['club.profile']);
      const logo = await upload(manager.auth, { purpose: 'club_logo', contentType: 'image/png', clubId: club.id }, fixtures.png(128, 128));
      await request(http).patch(`/v1/clubs/${club.id}`).set(manager.auth).send({ logoMediaId: logo.id }).expect(200);
      const caseId = (await pool.query(`SELECT id FROM moderation_cases WHERE media_id = $1`, [logo.id])).rows[0].id;
      await request(http).post(`/v1/admin/moderation-cases/${caseId}/reject`).set(admin.auth).send({ reason: 'Blurry.' }).expect(200);

      await request(http).delete(`/v1/clubs/${club.id}/managers/${manager.id}`).set(owner.auth).expect(204);
      await request(http).get(`/v1/media/${logo.id}`).set(manager.auth).expect(404);
      await request(http).post(`/v1/media/${logo.id}/appeals`).set(manager.auth).send({ statement: 'It is our real logo, please re-check.' }).expect(404);
      await request(http).delete(`/v1/media/${logo.id}`).set(manager.auth).expect(404);

      // The owner manages it although someone else uploaded it.
      await request(http).get(`/v1/media/${logo.id}`).set(owner.auth).expect(200);
      await request(http).post(`/v1/media/${logo.id}/appeals`).set(owner.auth).send({ statement: 'It is our real logo, please re-check.' }).expect(201);
      await request(http).delete(`/v1/media/${logo.id}`).set(owner.auth).expect(204);
      expect(ClubView.parse((await request(http).get(`/v1/clubs/${club.id}`).set(owner.auth)).body).logo).toBeNull();
    });

    it('locations: create, update, archive; another club’s location id is 404', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const other = await register(await signUp());
      const location = LocationView.parse((await request(http).post(`/v1/clubs/${club.id}/locations`).set(owner.auth).send(LOCATION).expect(201)).body);
      expect(location.countryCode).toBe('HU');
      await request(http).patch(`/v1/clubs/${club.id}/locations/${location.id}`).set(owner.auth).send({ name: 'Boathouse' }).expect(200);
      await request(http).patch(`/v1/clubs/${club.id}/locations/${location.id}`).set(owner.auth).send({ location: { lat: 95, lng: 0 } }).expect(400);
      // The same location id under a club the caller doesn't own: 403 (not staff); under their own other club: 404.
      await request(http).delete(`/v1/clubs/${other.id}/locations/${location.id}`).set(owner.auth).expect(403);
      const own2 = await register(owner);
      await request(http).delete(`/v1/clubs/${own2.id}/locations/${location.id}`).set(owner.auth).expect(404);
      await request(http).delete(`/v1/clubs/${club.id}/locations/${location.id}`).set(owner.auth).expect(204);
      expect(LocationList.parse((await request(http).get(`/v1/clubs/${club.id}/locations`)).body).data).toEqual([]);
    });
  });

  describe('team (BR-CLB-2/3/4)', () => {
    it('invitations: single use, email must match, concurrent accepts produce one manager', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const invitee = await signUp();
      const stranger = await signUp();
      const invitation = InvitationView.parse(
        (await request(http).post(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth).send({ email: invitee.email.toUpperCase(), permissions: ['bookings.manage'] }).expect(201)).body,
      );
      expect(JSON.stringify(invitation)).not.toMatch(/token/i);
      const dup = await request(http).post(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth).send({ email: invitee.email, permissions: [] }).expect(409);
      expect(problem(dup).code).toBe('INVITATION_EXISTS');

      const token = mail.mails.filter((m) => m.to.some((a) => a.address.toLowerCase() === invitee.email)).at(-1)!.link(/club-invitations/).searchParams.get('token')!;
      const mismatch = await request(http).post('/v1/manager-invitations/accept').set(stranger.auth).send({ token }).expect(403);
      expect(problem(mismatch).code).toBe('INVITATION_EMAIL_MISMATCH');
      const explorer = await signUp('explorer', invitee.email.replace('@', '+x@'));
      await request(http).post('/v1/manager-invitations/accept').set(explorer.auth).send({ token }).expect(403);

      const results = await Promise.all([1, 2, 3].map(() => request(http).post('/v1/manager-invitations/accept').set(invitee.auth).send({ token })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 422, 422]);
      const team = ManagerList.parse((await request(http).get(`/v1/clubs/${club.id}/managers`).set(owner.auth)).body);
      expect(team.data.map((m) => [m.role, m.permissions])).toEqual([['owner', ALL], ['manager', ['bookings.manage']]]);

      const already = await request(http).post(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth).send({ email: invitee.email, permissions: [] }).expect(409);
      expect(problem(already).code).toBe('ALREADY_STAFF');
      const bogus = await request(http).post('/v1/manager-invitations/accept').set(invitee.auth).send({ token: 'x'.repeat(32) }).expect(422);
      expect(problem(bogus).code).toBe('INVITATION_INVALID');
    });

    it('revoked and expired invitations cannot be accepted', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const a = await signUp();
      const b = await signUp();
      for (const who of [a, b]) {
        await request(http).post(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth).send({ email: who.email, permissions: [] }).expect(201);
      }
      const tokenFor = (acct: Account) => mail.mails.filter((m) => m.to.some((x) => x.address === acct.email)).at(-1)!.link(/club-invitations/).searchParams.get('token')!;
      const invitations = (await request(http).get(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth)).body.data as InvitationView[];
      await request(http).delete(`/v1/clubs/${club.id}/manager-invitations/${invitations.find((i) => i.email === a.email)!.id}`).set(owner.auth).expect(204);
      await request(http).post('/v1/manager-invitations/accept').set(a.auth).send({ token: tokenFor(a) }).expect(422);
      await pool.query(`UPDATE club_manager_invitations SET expires_at = now() - interval '1 minute' WHERE email = $1`, [b.email]);
      await request(http).post('/v1/manager-invitations/accept').set(b.auth).send({ token: tokenFor(b) }).expect(422);
      const listed = (await request(http).get(`/v1/clubs/${club.id}/manager-invitations`).set(owner.auth)).body.data as InvitationView[];
      expect(Object.fromEntries(listed.map((i) => [i.email, i.status]))).toEqual({ [a.email]: 'revoked', [b.email]: 'expired' });
    });

    it('managers leave or are removed and lose access at once; the owner cannot leave', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const m1 = await signUp();
      const m2 = await signUp();
      await addManager(owner, club.id, m1, ['club.profile']);
      await addManager(owner, club.id, m2, ['club.profile']);
      await request(http).patch(`/v1/clubs/${club.id}`).set(m1.auth).send({ description: 'by m1' }).expect(200);
      await request(http).delete(`/v1/clubs/${club.id}/managers/${m2.id}`).set(m1.auth).expect(403);
      await request(http).delete(`/v1/clubs/${club.id}/managers/${m1.id}`).set(m1.auth).expect(204);
      await request(http).patch(`/v1/clubs/${club.id}`).set(m1.auth).send({ description: 'gone' }).expect(403);
      const ownerLeave = await request(http).delete(`/v1/clubs/${club.id}/managers/${owner.id}`).set(owner.auth).expect(409);
      expect(problem(ownerLeave).code).toBe('OWNER_CANNOT_LEAVE');
      const ownerPerms = await request(http).patch(`/v1/clubs/${club.id}/managers/${owner.id}`).set(owner.auth).send({ permissions: [] }).expect(409);
      expect(problem(ownerPerms).code).toBe('CANNOT_CHANGE_OWNER');
    });

    it('dashboard shows the subscription to the owner only', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const manager = await signUp();
      await addManager(owner, club.id, manager, ALL);
      const mine = ClubDashboard.parse((await request(http).get(`/v1/clubs/${club.id}/dashboard`).set(owner.auth).expect(200)).body);
      expect(mine).toMatchObject({ verificationStatus: 'unverified', subscription: { status: 'inactive' }, counts: { managers: 2, pendingInvitations: 0, locations: 0 } });
      const theirs = ClubDashboard.parse((await request(http).get(`/v1/clubs/${club.id}/dashboard`).set(manager.auth).expect(200)).body);
      expect(theirs.subscription).toBeNull();
    });
  });

  describe('verification (BR-CLB-6/7, BR-MED-4, BR-ADM-4)', () => {
    it('documents are private; submit → request info → respond → approve, all audited', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const manager = await signUp();
      await addManager(owner, club.id, manager, ALL);

      const doc = await upload(owner.auth, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, PDF);
      expect(doc).toMatchObject({ status: 'approved', kind: 'document' }); // no public moderation
      expect((await pool.query('SELECT count(*)::int AS n FROM moderation_cases WHERE media_id = $1', [doc.id])).rows[0].n).toBe(0);
      await request(http).get(`/v1/media/${doc.id}`).set(manager.auth).expect(404);
      await request(http).get(`/v1/media/${doc.id}`).expect(404);
      await request(http).get(`/v1/media/${doc.id}`).set(admin.auth).expect(404); // admins use the admin API

      const fake = await upload(owner.auth, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, Buffer.from('<html>not a pdf</html>'.padEnd(40))).catch(() => null);
      expect(fake).toBeNull();

      const submitted = VerificationStatusView.parse(
        (await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc.id, type: 'business_registration' }] }).expect(201)).body,
      );
      expect(submitted).toMatchObject({ status: 'pending', current: { status: 'submitted' } });
      const requestId = submitted.current!.id;

      const queue = AdminVerificationRequestPage.parse((await request(http).get('/v1/admin/verification-requests').set(admin.auth).expect(200)).body);
      expect(queue.data.find((r) => r.id === requestId)).toMatchObject({ club: { id: club.id }, documents: [{ url: null }] });
      await request(http).get('/v1/admin/verification-requests').set(owner.auth).expect(403);

      const viewed = AdminVerificationRequestView.parse((await request(http).get(`/v1/admin/verification-requests/${requestId}`).set(admin.auth).set('X-Request-Id', 'req-view-verif-1').expect(200)).body);
      expect((await fetch(viewed.documents[0]!.url!)).status).toBe(200);

      await request(http).post(`/v1/admin/verification-requests/${requestId}/request-info`).set(admin.auth).send({ note: 'Need a newer extract.' }).expect(200);
      expect(VerificationStatusView.parse((await request(http).get(`/v1/clubs/${club.id}/verification`).set(owner.auth)).body)).toMatchObject({
        status: 'needs_info',
        current: { infoRequestNote: 'Need a newer extract.' },
      });
      await request(http).post(`/v1/admin/verification-requests/${requestId}/approve`).set(admin.auth).expect(409);
      await request(http).post(`/v1/verification-requests/${requestId}/responses`).set(manager.auth).send({ note: 'Attached.' }).expect(403);
      await request(http).post(`/v1/verification-requests/${requestId}/responses`).set((await signUp()).auth).send({ note: 'Attached.' }).expect(404);
      await request(http).post(`/v1/verification-requests/${requestId}/responses`).set(owner.auth).send({ note: 'Attached the new extract.' }).expect(200);
      await request(http).post(`/v1/admin/verification-requests/${requestId}/approve`).set(admin.auth).expect(200);

      expect(ClubView.parse((await request(http).get(`/v1/clubs/${club.id}`)).body).verified).toBe(true);
      const again = await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc.id, type: 'other' }] }).expect(409);
      expect(problem(again).code).toBe('VERIFICATION_NOT_ALLOWED');

      const { rows } = await pool.query(`SELECT action, request_id FROM audit_logs WHERE target_id = $1 ORDER BY created_at`, [requestId]);
      expect(rows.map((r) => r.action)).toEqual(['verification.request.viewed', 'verification.request.needs_info', 'verification.request.approved']);
      expect(rows[0].request_id).toBe('req-view-verif-1');
    });

    it('a document of an open request cannot be deleted', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const doc = await upload(owner.auth, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, PDF);
      await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc.id, type: 'identity' }] }).expect(201);
      const res = await request(http).delete(`/v1/media/${doc.id}`).set(owner.auth).expect(409);
      expect(problem(res).code).toBe('MEDIA_INVALID_STATE');
    });

    it('rejects foreign or unfinished documents, and two simultaneous submits open one request', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const otherOwner = await signUp();
      const other = await register(otherOwner);
      const foreign = await upload(otherOwner.auth, { purpose: 'verification_document', contentType: 'application/pdf', clubId: other.id }, PDF);
      const bad = await request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: foreign.id, type: 'identity' }] }).expect(422);
      expect(problem(bad).code).toBe('INVALID_DOCUMENT');

      const doc = await upload(owner.auth, { purpose: 'verification_document', contentType: 'application/pdf', clubId: club.id }, PDF);
      const results = await Promise.all(
        [1, 2, 3].map(() => request(http).post(`/v1/clubs/${club.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: doc.id, type: 'identity' }] })),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect((await pool.query(`SELECT count(*)::int AS n FROM club_verification_requests WHERE club_id = $1`, [club.id])).rows[0].n).toBe(1);
    });
  });

  describe('subscriptions (Q-07, BR-CLB-5)', () => {
    it('admins set status with an audited note; owners read it; independent of verification', async () => {
      const owner = await signUp();
      const club = await register(owner);
      await request(http).put(`/v1/admin/clubs/${club.id}/subscription`).set(owner.auth).send({ status: 'active', note: 'self-serve?' }).expect(403);
      const set = SubscriptionView.parse(
        (await request(http).put(`/v1/admin/clubs/${club.id}/subscription`).set(admin.auth).send({ status: 'active', currentPeriodEnd: '2027-02-05T00:00:00Z', note: 'Paid by transfer.' }).expect(200)).body,
      );
      expect(set).toMatchObject({ status: 'active', currentPeriodEnd: '2027-02-05T00:00:00.000Z', cancelAtPeriodEnd: false });
      expect(SubscriptionView.parse((await request(http).get(`/v1/clubs/${club.id}/subscription`).set(owner.auth)).body).status).toBe('active');
      expect(ClubView.parse((await request(http).get(`/v1/clubs/${club.id}`)).body).verified).toBe(false);
      const { rows } = await pool.query(`SELECT metadata FROM audit_logs WHERE action = 'subscription.status.set' AND target_id = $1`, [club.id]);
      expect(rows[0].metadata).toEqual({ from: 'inactive', to: 'active', note: 'Paid by transfer.' });
      const listed = AdminSubscriptionPage.parse((await request(http).get('/v1/admin/subscriptions?status=active').set(admin.auth).expect(200)).body);
      expect(listed.data.map((s) => s.club.id)).toContain(club.id);
      await request(http).put(`/v1/admin/clubs/${randomUUID()}/subscription`).set(admin.auth).send({ status: 'active', note: 'nope' }).expect(404);
    });
  });

  describe('suspension and account deletion', () => {
    it('suspended clubs are hidden from the public but not from their staff', async () => {
      const owner = await signUp();
      const club = await register(owner);
      await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.id]);
      await request(http).get(`/v1/clubs/${club.id}`).expect(404);
      await request(http).get(`/v1/clubs/${club.id}/locations`).expect(404);
      await request(http).get(`/v1/clubs/${club.id}`).set(owner.auth).expect(200);
    });

    it('Q-24: owners cannot request deletion; an anonymized manager leaves the team and their invitations are revoked', async () => {
      const owner = await signUp();
      const club = await register(owner);
      const res = await request(http).post('/v1/me/deletion').set(owner.auth).send({ password: PASSWORD }).expect(409);
      expect(problem(res).code).toBe('OWNS_CLUBS');

      const manager = await signUp();
      await addManager(owner, club.id, manager, ALL);
      const second = await register(await signUp());
      // A pending invitation to the manager's address from another club.
      const secondOwner = (await pool.query(`SELECT user_id FROM club_staff WHERE club_id = $1`, [second.id])).rows[0].user_id;
      await pool.query(
        `INSERT INTO club_manager_invitations (club_id, email, token_hash, invited_by, expires_at) VALUES ($1, $2, $3, $4, now() + interval '1 day')`,
        [second.id, manager.email, `hash-${randomUUID()}`, secondOwner],
      );
      await request(http).post('/v1/me/deletion').set(manager.auth).send({ password: PASSWORD }).expect(200);
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '15 days' WHERE id = $1`, [manager.id]);
      expect(await app.get(AccountsService).anonymizeDueAccounts()).toBe(1);

      const team = ManagerList.parse((await request(http).get(`/v1/clubs/${club.id}/managers`).set(owner.auth)).body);
      expect(team.data.map((m) => m.userId)).toEqual([owner.id]);
      const { rows } = await pool.query(`SELECT status FROM club_manager_invitations WHERE club_id = $1`, [second.id]);
      expect(rows.map((r) => r.status)).toEqual(['revoked']);
    });
  });
});
