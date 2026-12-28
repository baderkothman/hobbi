import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { BookingView, ConversationView, InitiateUploadResponse, MediaView, PostView, ReportReceipt, ReviewView } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { type Account, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { SPEC_PATH } from './support/contract.js';
import { fixtures } from './support/media-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

/**
 * Phase 4 authorization sweep, generated from openapi.json. Every operation must appear in
 * EXPECTED, so a new one cannot go untested. Each is called with real fixture ids (owned by club A
 * and explorer A) and its documented example body, by the roles that must be refused:
 * - anonymous: exactly 401 on every operation that requires sign-in;
 * - X, an unrelated explorer; B, the owner of another club; M, a manager of club A without any
 *   permission: 403 or 404 where EXPECTED lists them, never a success, 400, 422 or 5xx;
 * - P, an account awaiting deletion: exactly 403 outside the restricted-session allowlist.
 */
type Role = 'X' | 'B' | 'M';
const ALL: Role[] = ['X', 'B', 'M'];
const CLUBS: Role[] = ['B', 'M'];
const NONE: Role[] = [];

/** Who must be refused, per operation. `NONE`: public, or every signed-in role may act on its own data. */
const EXPECTED: Record<string, Role[]> = {
  // accounts, auth: the caller's own data
  'accounts.cancelDeletion': NONE, 'accounts.getMe': NONE, 'accounts.replaceInterests': NONE, 'accounts.requestDeletion': NONE, 'accounts.updateMe': NONE,
  'auth.changePassword': NONE, 'auth.listSessions': NONE, 'auth.login': NONE, 'auth.logout': NONE, 'auth.refreshToken': NONE, 'auth.register': NONE,
  'auth.requestPasswordReset': NONE, 'auth.resetPassword': NONE, 'auth.revokeOtherSessions': NONE, 'auth.revokeSession': NONE,
  // activities of club A
  'activities.cancelSession': ALL, 'activities.create': ALL, 'activities.createSeries': ALL, 'activities.createSession': ALL, 'activities.deleteDraft': ALL,
  'activities.endSeries': ALL, 'activities.listClubSessions': ALL, 'activities.listForClub': NONE, 'activities.listSeries': ALL, 'activities.publish': ALL, 'activities.unpublish': ALL,
  'activities.update': ALL, 'activities.updateSeries': ALL, 'activities.updateSession': ALL,
  // administration
  'admin.approveModerationCase': ALL, 'admin.approveVerification': ALL, 'admin.dismissReport': ALL, 'admin.escalateModerationCase': ALL, 'admin.getClub': ALL,
  'admin.getDashboard': ALL, 'admin.getModerationCase': ALL, 'admin.getPlatformStats': ALL, 'admin.getReport': ALL, 'admin.getUser': ALL,
  'admin.getVerificationRequest': ALL, 'admin.listActivities': ALL, 'admin.listAuditLogs': ALL, 'admin.listCampaigns': ALL, 'admin.listClubs': ALL,
  'admin.listModerationCases': ALL, 'admin.listReports': ALL, 'admin.listUsers': ALL, 'admin.listVerificationRequests': ALL, 'admin.rejectModerationCase': ALL,
  'admin.rejectVerification': ALL, 'admin.removeReportedContent': ALL, 'admin.requestVerificationInfo': ALL, 'admin.restoreClub': ALL, 'admin.restoreUser': ALL,
  'admin.suspendClub': ALL, 'admin.suspendUser': ALL, 'admin.unpublishActivity': ALL, 'subscriptions.listAll': ALL, 'subscriptions.setStatus': ALL,
  // analytics and exports of club A
  'analytics.getActivityStats': ALL, 'analytics.getBookingStats': ALL, 'analytics.getClubOverview': ALL, 'analytics.getFollowerStats': ALL,
  'analytics.getParticipantStats': ALL, 'exports.exportBookings': ALL, 'exports.exportFollowers': ALL, 'exports.exportParticipants': ALL,
  // attendance and bookings (explorer A's booking at club A)
  'attendance.checkInByTicket': ALL, 'attendance.listParticipants': ALL, 'attendance.recordAttendance': ALL, 'attendance.sendAnnouncement': ALL,
  'bookings.approve': ALL, 'bookings.cancel': ALL, 'bookings.create': CLUBS, 'bookings.exportCalendarEvent': ALL, 'bookings.get': ALL,
  'bookings.getTicket': ALL, 'bookings.listForClub': ALL, 'bookings.listMine': NONE, 'bookings.participation': NONE, 'bookings.reject': ALL,
  // campaigns of club A
  'campaigns.cancelScheduled': ALL, 'campaigns.create': ALL, 'campaigns.deleteDraft': ALL, 'campaigns.get': ALL, 'campaigns.listForClub': ALL,
  'campaigns.send': ALL, 'campaigns.update': ALL,
  // club A management
  'clubs.acceptManagerInvitation': NONE, 'clubs.archiveLocation': ALL, 'clubs.createLocation': ALL, 'clubs.getDashboard': ['X', 'B'],
  'clubs.getSettings': ALL, 'clubs.inviteManager': ALL, 'clubs.listLocations': NONE, 'clubs.listManagerInvitations': ALL, 'clubs.listManagers': ['X', 'B'],
  'clubs.listMine': NONE, 'clubs.register': ['X'], 'clubs.removeManager': ['X', 'B'], 'clubs.revokeManagerInvitation': ALL, 'clubs.updateLocation': ALL,
  'clubs.updateManagerPermissions': ALL, 'clubs.updateProfile': ALL, 'clubs.updateSettings': ALL,
  'subscriptions.get': ALL, 'verification.getStatus': ALL, 'verification.respondToInfoRequest': ALL, 'verification.submit': ALL,
  // community (explorer A's post, comment and story in club A's community)
  'community.approveMembershipRequest': ALL, 'community.createComment': CLUBS, 'community.createPost': NONE, 'community.createStory': NONE,
  'community.deleteComment': ALL, 'community.deletePost': ALL, 'community.deleteStory': ALL, 'community.getFeed': NONE, 'community.getPost': NONE,
  'community.hidePost': ALL, 'community.likePost': CLUBS, 'community.listClubPosts': NONE, 'community.listComments': NONE, 'community.listMembers': ALL,
  'community.listMembershipRequests': ALL, 'community.listPersonPosts': NONE, 'community.listStoryFeed': NONE, 'community.pinPost': ALL,
  'community.rejectMembershipRequest': ALL, 'community.removeMember': ALL, 'community.requestMembership': CLUBS, 'community.unhidePost': ALL,
  'community.unlikePost': CLUBS, 'community.unpinPost': ALL, 'community.updatePost': ALL, 'community.withdrawMembershipRequest': ALL,
  // discovery and health: public
  'discovery.getActivity': NONE, 'discovery.getClub': NONE, 'discovery.listActivitySessions': NONE, 'discovery.listCategories': NONE,
  'discovery.listRecommendedActivities': NONE, 'discovery.searchActivities': NONE, 'discovery.searchClubs': NONE, 'health.live': NONE, 'health.ready': NONE,
  // media (explorer A's upload, still in moderation)
  'media.completeUpload': ALL, 'media.createAppeal': ALL, 'media.delete': ALL, 'media.get': ALL, 'media.initiateUpload': NONE,
  // messaging (explorer A ↔ club A)
  'messaging.broadcastToParticipants': ALL, 'messaging.getConversation': ALL, 'messaging.getUnreadCount': NONE, 'messaging.listConversations': NONE,
  'messaging.listMessages': ALL, 'messaging.markConversationRead': ALL, 'messaging.muteConversation': ALL, 'messaging.openConversation': NONE,
  'messaging.sendMessage': ALL, 'messaging.unmuteConversation': ALL,
  // notifications (explorer A's)
  'notifications.delete': ALL, 'notifications.list': NONE, 'notifications.markAllRead': NONE, 'notifications.markRead': ALL,
  'notifications.registerPushDevice': NONE, 'notifications.unregisterPushDevice': ALL,
  // reviews
  'reviews.create': ALL, 'reviews.listForClub': NONE, 'reviews.listMine': CLUBS, 'reviews.upsertReply': ALL,
  // safety
  'safety.blockPerson': NONE, 'safety.createReport': NONE, 'safety.escalateReport': ALL, 'safety.listBlocks': NONE, 'safety.listClubReports': ALL,
  'safety.resolveClubReport': ALL, 'safety.unblockPerson': NONE,
  // social
  'social.followClub': CLUBS, 'social.followPerson': CLUBS, 'social.getPerson': NONE, 'social.listClubFollowers': ALL, 'social.listFollowers': NONE,
  'social.listFollowing': NONE, 'social.listFriends': CLUBS, 'social.listMutualConnections': CLUBS, 'social.searchPeople': NONE,
  'social.unfollowClub': CLUBS, 'social.unfollowPerson': CLUBS, 'social.updateClubFollow': CLUBS,
  // waitlists (explorer A's entry at club A)
  'waitlists.acceptOffer': ALL, 'waitlists.declineOffer': ALL, 'waitlists.join': CLUBS, 'waitlists.listForSession': ALL, 'waitlists.listMine': CLUBS,
  'waitlists.offerSpot': ALL, 'waitlists.removeEntry': ALL,
};

/** BR-ACC-8: what an account awaiting deletion may still do (AccountStatusInterceptor). */
const PENDING_ALLOWED = new Set(['accounts.getMe', 'accounts.updateMe', 'accounts.cancelDeletion', 'auth.logout', 'auth.listSessions', 'auth.revokeSession', 'auth.revokeOtherSessions', 'notifications.unregisterPushDevice']);

type Op = { operationId: string; method: string; path: string; optional: boolean; bodyRef?: string; security: boolean };

describe('Authorization sweep (Phase 4)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const spec = JSON.parse(readFileSync(SPEC_PATH, 'utf8')) as {
    paths: Record<string, Record<string, { operationId: string; description: string; security?: unknown[]; requestBody?: { content: Record<string, { schema: { $ref?: string } }> } }>>;
    components: { schemas: Record<string, { example?: unknown }> };
  };
  const ops: Op[] = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item).map(([method, o]) => ({
      operationId: o.operationId,
      method,
      path,
      optional: o.description.includes('optional (cookie session or bearer token)'),
      security: Boolean(o.security?.length),
      bodyRef: o.requestBody?.content['application/json']?.schema.$ref?.split('/').pop(),
    })),
  );

  const roles = {} as Record<Role | 'P', Account>;
  const ids: Record<string, string> = {};

  /** A path parameter's fixture id, by name and where it appears. */
  const idFor = (name: string, path: string): string => {
    if (name === 'requestId') return path.includes('membership-requests') ? ids.membershipRequest! : ids.verificationRequest!;
    if (name === 'sessionId') return path.startsWith('/v1/auth') ? ids.authSession! : ids.session!;
    if (name === 'userId') {
      if (path.includes('/managers/')) return ids.manager!;
      if (path.includes('/members/')) return ids.member!;
      return ids.explorer!;
    }
    const id = ids[name.replace(/Id$/, '')];
    if (!id) throw new Error(`no fixture for {${name}} in ${path}`);
    return id;
  };
  const call = (op: Op, auth: Record<string, string> | null) => {
    const url = op.path.replace(/\{([^}]+)\}/g, (_, name: string) => idFor(name, op.path));
    const query =
      op.path.includes('/analytics/') || op.path.includes('/exports/')
        ? { from: '2027-01-01', to: '2027-01-31' }
        : op.path === '/v1/admin/stats'
          ? { from: '2027-01-01', to: '2027-01-02' }
          : op.path === '/v1/clubs/{clubId}/sessions'
            ? { from: '2027-01-01T00:00:00Z', to: '2027-01-08T00:00:00Z' }
            : {};
    let req = request(http)[op.method as 'get'](url).query(query);
    if (auth) req = req.set(auth);
    const body = op.bodyRef ? spec.components.schemas[op.bodyRef]?.example : undefined;
    return body === undefined ? req : req.send(body as object);
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);

    // Club A, its permission-less manager, explorer A, and the outsiders.
    const owner = await signUp('club', 'Owner A');
    const club = await makeClub(owner);
    ids.club = club.clubId;
    ids.location = club.locationId;
    roles.M = await signUp('club', 'Manager without permissions');
    await addManager(owner, club.clubId, roles.M, []);
    ids.manager = roles.M.id;
    roles.X = await signUp('explorer', 'Unrelated explorer');
    roles.B = await signUp('club', 'Owner B');
    await makeClub(roles.B);
    roles.P = await signUp('explorer', 'Leaving');
    const explorer = await signUp('explorer', 'Explorer A');
    ids.explorer = explorer.id;

    const { activityId, sessionId } = await makeSession(owner, club, { capacity: 5 });
    ids.activity = activityId;
    ids.session = sessionId;
    const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);
    ids.booking = booking.id;
    const series = await request(http).post(`/v1/activities/${activityId}/series`).set(owner.auth).send(spec.components.schemas.CreateSeriesRequest!.example as object).expect(201);
    ids.series = series.body.id as string;

    // A full session with explorer A waiting.
    const full = await makeSession(owner, club, { capacity: 1, title: 'Full class' });
    const taker = await signUp('explorer', 'Taker');
    await book(taker, full.sessionId).expect(201);
    ids.entry = (await request(http).post(`/v1/sessions/${full.sessionId}/waitlist-entries`).set(explorer.auth).send({}).expect(201)).body.id as string;

    // A review on an ended session (moved into the past: time passing).
    const past = await makeSession(owner, club, { title: 'Past class' });
    const pastBooking = BookingView.parse((await book(explorer, past.sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${pastBooking.id}/approve`).set(owner.auth).expect(200);
    await pool.query(`UPDATE activity_sessions SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [past.sessionId]);
    ids.review = ReviewView.parse((await request(http).post(`/v1/bookings/${pastBooking.id}/review`).set(explorer.auth).send({ rating: 4 }).expect(201)).body).id;

    // Community: explorer A is a member and posts; a pending request from someone else.
    await pool.query(`UPDATE club_settings SET membership_mode = 'open' WHERE club_id = $1`, [club.clubId]);
    await request(http).post(`/v1/clubs/${club.clubId}/membership-requests`).set(explorer.auth).expect(201);
    ids.member = explorer.id;
    await pool.query(`UPDATE club_settings SET membership_mode = 'approval' WHERE club_id = $1`, [club.clubId]);
    const requester = await signUp('explorer', 'Requester');
    ids.membershipRequest = (await request(http).post(`/v1/clubs/${club.clubId}/membership-requests`).set(requester.auth).expect(201)).body.id as string;
    const post = PostView.parse((await request(http).post('/v1/posts').set(explorer.auth).send({ body: 'Hello club', visibility: 'members', communityClubId: club.clubId }).expect(201)).body);
    ids.post = post.id;
    ids.comment = (await request(http).post(`/v1/posts/${post.id}/comments`).set(explorer.auth).send({ body: 'First!' }).expect(201)).body.id as string;
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO media (owner_user_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
       VALUES ($1, 'story', 'image', 'image/jpeg', 100, $2, 'approved', now()) RETURNING id`,
      [explorer.id, `media/test/${randomUUID()}.jpg`],
    );
    ids.story = (await request(http).post('/v1/stories').set(explorer.auth).send({ mediaId: rows[0]!.id }).expect(201)).body.id as string;
    ids.report = ReportReceipt.parse((await request(http).post('/v1/reports').set(owner.auth).send({ targetType: 'comment', targetId: ids.comment, reason: 'spam' }).expect(201)).body).id;

    // Media in moderation, a conversation, a notification, a push device, a campaign, an invitation.
    const started = InitiateUploadResponse.parse((await request(http).post('/v1/media/uploads').set(explorer.auth).send({ purpose: 'avatar', contentType: 'image/png', sizeBytes: fixtures.png(8, 8).length }).expect(201)).body);
    await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(fixtures.png(8, 8)) });
    const media = MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(explorer.auth).expect(200)).body);
    ids.media = media.id;
    ids.case = (await pool.query<{ id: string }>('SELECT id FROM moderation_cases WHERE media_id = $1', [media.id])).rows[0]!.id;
    ids.conversation = ConversationView.parse((await request(http).post('/v1/conversations').set(explorer.auth).send({ clubId: club.clubId }).expect(200)).body).id;
    ids.notification = (await pool.query<{ id: string }>('SELECT id FROM notifications WHERE recipient_user_id = $1 LIMIT 1', [explorer.id])).rows[0]!.id;
    ids.device = (await request(http).post('/v1/push-devices').set(explorer.auth).send({ expoPushToken: 'ExponentPushToken[sweep-device-0001]', platform: 'ios' }).expect(200)).body.id as string;
    ids.campaign = (await request(http).post(`/v1/clubs/${club.clubId}/campaigns`).set(owner.auth).send({ type: 'announcement', audience: 'followers', title: 'News', body: 'Hello' }).expect(201)).body.id as string;
    ids.invitation = (await request(http).post(`/v1/clubs/${club.clubId}/manager-invitations`).set(owner.auth).send({ email: 'invitee@example.com', permissions: ['messaging'] }).expect(201)).body.id as string;
    ids.authSession = 'n_unknown';

    // A verification request of a second club of owner A (club A is verified directly by the fixture).
    const second = (await request(http).post('/v1/clubs').set(owner.auth).send({ name: 'Owner A second club' }).expect(201)).body as { id: string };
    const docStart = InitiateUploadResponse.parse(
      (await request(http).post('/v1/media/uploads').set(owner.auth).send({ purpose: 'verification_document', contentType: 'application/pdf', sizeBytes: 64, clubId: second.id }).expect(201)).body,
    );
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n'.padEnd(64, ' '));
    await fetch(docStart.upload.url, { method: 'PUT', headers: docStart.upload.headers, body: new Uint8Array(pdf) });
    await request(http).post(`/v1/media/${docStart.media.id}/complete`).set(owner.auth).expect(200);
    const submitted = await request(http).post(`/v1/clubs/${second.id}/verification-requests`).set(owner.auth).send({ documents: [{ mediaId: docStart.media.id, type: 'identity' }] }).expect(201);
    ids.verificationRequest = submitted.body.current.id as string;

    await request(http).post('/v1/me/deletion').set(roles.P.auth).send({ password: PASSWORD }).expect(200);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  it('lists every documented operation in the expectation table', () => {
    const documented = ops.map((o) => o.operationId).sort();
    expect(Object.keys(EXPECTED).sort()).toEqual(documented);
  });

  it('refuses anonymous callers with 401 on every operation that needs sign-in', async () => {
    const wrong: string[] = [];
    for (const op of ops.filter((o) => o.security && !o.optional)) {
      const res = await call(op, null);
      if (res.status !== 401) wrong.push(`${op.operationId} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each<Role>(['X', 'B', 'M'])('refuses role %s wherever the table says so (403 or 404, never success or a validation error)', async (role) => {
    const wrong: string[] = [];
    for (const op of ops.filter((o) => EXPECTED[o.operationId]?.includes(role))) {
      const res = await call(op, roles[role].auth);
      if (res.status !== 403 && res.status !== 404) wrong.push(`${op.operationId} → ${res.status} ${res.body?.code ?? ''}`);
    }
    expect(wrong).toEqual([]);
  });

  it('restricts an account awaiting deletion to its allowlist (exactly 403 elsewhere)', async () => {
    const wrong: string[] = [];
    for (const op of ops.filter((o) => o.security && !PENDING_ALLOWED.has(o.operationId) && o.operationId !== 'auth.changePassword')) {
      const res = await call(op, roles.P.auth);
      if (res.status !== 403) wrong.push(`${op.operationId} → ${res.status} ${res.body?.code ?? ''}`);
    }
    expect(wrong).toEqual([]);
  });
});
