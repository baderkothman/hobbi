import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import {
  BookingView,
  BroadcastReceipt,
  ConversationPage,
  ConversationView,
  MessagePage,
  MessageView,
  NotificationPage,
  ProblemDetails,
  ReadState,
  UnreadCount,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { type Account, type Auth, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Messaging (M8)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const open = (who: Account, body: Record<string, string>) => request(http).post('/v1/conversations').set(who.auth).send(body);
  const openWith = async (who: Account, body: Record<string, string>) => ConversationView.parse((await open(who, body).expect(200)).body);
  const send = (who: Account, conversationId: string, body: string, clientMessageId: string = randomUUID()) =>
    request(http).post(`/v1/conversations/${conversationId}/messages`).set(who.auth).send({ clientMessageId, body });
  const say = async (who: Account, conversationId: string, body: string) => MessageView.parse((await send(who, conversationId, body).expect(201)).body);
  const inbox = async (who: Account, query: Record<string, string> = {}) =>
    ConversationPage.parse((await request(http).get('/v1/conversations').query(query).set(who.auth).expect(200)).body);
  const view = async (who: Account, conversationId: string) =>
    ConversationView.parse((await request(http).get(`/v1/conversations/${conversationId}`).set(who.auth).expect(200)).body);
  const history = async (who: Account, conversationId: string, query: Record<string, string> = {}) =>
    MessagePage.parse((await request(http).get(`/v1/conversations/${conversationId}/messages`).query(query).set(who.auth).expect(200)).body);
  const unread = async (who: Account, query: Record<string, string> = {}) =>
    UnreadCount.parse((await request(http).get('/v1/conversations/unread-count').query(query).set(who.auth).expect(200)).body);
  const read = async (who: Account, conversationId: string, body: Record<string, string> = {}) =>
    ReadState.parse((await request(http).post(`/v1/conversations/${conversationId}/read`).set(who.auth).send(body).expect(200)).body);
  const messageNotifications = async (who: Account) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(who.auth).expect(200)).body).data.filter(
      (n) => n.type === 'message.received',
    );
  const block = (who: Account, target: string) => request(http).put(`/v1/users/${target}/block`).set(who.auth).expect(204);
  const approve = async (owner: Auth, explorer: Account, sessionId: string) => {
    const booking = BookingView.parse((await book(explorer, sessionId).expect(201)).body);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner).expect(200);
    return booking.id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  describe('explorer to explorer (BR-MSG-1, -4, -5)', () => {
    it('opens one conversation per pair, shown in inboxes once it has a message', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const first = await openWith(ann, { userId: bob.id });
      expect(first).toMatchObject({ kind: 'user_user', asClubId: null, canSend: true, lastMessage: null, unreadCount: 0 });
      expect(first.counterpart).toMatchObject({ type: 'person', person: { id: bob.id, displayName: 'Bob' }, club: null });
      expect((await openWith(bob, { userId: ann.id })).id).toBe(first.id);
      expect(problem(await open(ann, { userId: ann.id }).expect(422)).code).toBe('CANNOT_MESSAGE_SELF');
      await open(ann, { userId: randomUUID() }).expect(404);
      await open(ann, { userId: bob.id, clubId: randomUUID() }).expect(400);
      expect((await inbox(bob)).data).toEqual([]);

      const hello = await say(ann, first.id, 'Hi Bob <b>not html</b>');
      expect(hello).toMatchObject({ sender: { type: 'person', userId: ann.id, clubId: null }, mine: true, kind: 'text', body: 'Hi Bob <b>not html</b>' });
      const bobInbox = await inbox(bob);
      expect(bobInbox.data.map((c) => c.id)).toEqual([first.id]);
      expect(bobInbox.data[0]).toMatchObject({ unreadCount: 1, lastMessage: { id: hello.id, mine: false, clientMessageId: null } });
      expect(await unread(bob)).toEqual({ conversations: 1, messages: 1, clubId: null });
      expect(await unread(ann)).toEqual({ conversations: 0, messages: 0, clubId: null });
    });

    it('sends idempotently per clientMessageId and refuses a reused id', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openWith(ann, { userId: bob.id });
      const clientId = randomUUID();
      const sent = MessageView.parse((await send(ann, id, 'once', clientId).expect(201)).body);
      const again = MessageView.parse((await send(ann, id, 'once', clientId).expect(201)).body);
      expect(again.id).toBe(sent.id);
      expect(again.clientMessageId).toBe(clientId);
      expect(problem(await send(ann, id, 'different text', clientId).expect(422)).code).toBe('CLIENT_MESSAGE_ID_REUSED');
      const results = await Promise.all(Array.from({ length: 5 }, () => send(ann, id, 'racing', 'same-race-id')));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect((await history(bob, id)).data).toHaveLength(2);
      await send(ann, id, '   ').expect(400);
      await send(ann, id, 'x'.repeat(4001)).expect(400);
    });

    it('pages history newest first and reads monotonically', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openWith(ann, { userId: bob.id });
      const sent: MessageView[] = [];
      for (let i = 0; i < 5; i++) sent.push(await say(ann, id, `m${i}`));
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: MessagePage = await history(bob, id, { limit: '2', ...(cursor ? { cursor } : {}) });
        seen.push(...page.data.map((m) => m.body));
        cursor = page.page.nextCursor;
      } while (cursor);
      expect(seen).toEqual(['m4', 'm3', 'm2', 'm1', 'm0']);

      expect((await read(bob, id, { lastReadMessageId: sent[2]!.id })).unreadCount).toBe(2);
      expect((await view(ann, id)).counterpartRead.lastReadMessageId).toBe(sent[2]!.id);
      const back = await read(bob, id, { lastReadMessageId: sent[0]!.id });
      expect(back).toMatchObject({ lastReadMessageId: sent[2]!.id, unreadCount: 2 }); // never moves backwards
      expect(await read(bob, id)).toMatchObject({ lastReadMessageId: sent[4]!.id, unreadCount: 0 });
      await request(http).post(`/v1/conversations/${id}/read`).set(bob.auth).send({ lastReadMessageId: randomUUID() }).expect(404);
    });

    it('notifies once per unread conversation, never with the text, and not when muted (Q-36, BR-MSG-7, BR-NTF-5)', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openWith(ann, { userId: bob.id });
      await say(ann, id, 'call me on +36301234567');
      await say(ann, id, 'second');
      let notes = await messageNotifications(bob);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ title: 'Ann', data: { conversationId: id } });
      expect(JSON.stringify(notes)).not.toContain('+36301234567');
      expect(await messageNotifications(ann)).toEqual([]);

      await read(bob, id);
      expect((await messageNotifications(bob)).every((n) => n.readAt !== null)).toBe(true);
      await say(ann, id, 'third');
      expect((await messageNotifications(bob)).filter((n) => n.readAt === null)).toHaveLength(1);

      await read(bob, id);
      const muted = ConversationView.parse((await request(http).put(`/v1/conversations/${id}/mute`).set(bob.auth).expect(200)).body);
      expect(muted.muted).toBe(true);
      await say(ann, id, 'while muted');
      notes = await messageNotifications(bob);
      expect(notes.filter((n) => n.readAt === null)).toHaveLength(0);
      expect((await unread(bob)).messages).toBe(1); // muted still counts
      await request(http).delete(`/v1/conversations/${id}/mute`).set(bob.auth).expect(204);
      expect((await view(bob, id)).muted).toBe(false);
    });

    it('keeps conversations private to their participants', async () => {
      const [ann, bob, eve] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob'), await signUp('explorer', 'Eve')];
      const { id } = await openWith(ann, { userId: bob.id });
      await say(ann, id, 'private');
      for (const path of [`/v1/conversations/${id}`, `/v1/conversations/${id}/messages`]) await request(http).get(path).set(eve.auth).expect(404);
      await send(eve, id, 'intrude').expect(404);
      await request(http).post(`/v1/conversations/${id}/read`).set(eve.auth).send({}).expect(404);
      await request(http).put(`/v1/conversations/${id}/mute`).set(eve.auth).expect(404);
      await request(http).get('/v1/conversations').expect(401);
    });
  });

  describe('explorers and clubs (BR-MSG-2, Q-35)', () => {
    it('staff with messaging share the club inbox; the club’s messages never name the staff member', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const [writer, noPerm, otherOwner] = [await signUp('club', 'Writer'), await signUp('club', 'NoPerm'), await signUp('club', 'Other')];
      await addManager(owner, club.clubId, writer, ['messaging']);
      await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
      await makeClub(otherOwner);
      const ann = await signUp('explorer', 'Ann');

      const conversation = await openWith(ann, { clubId: club.clubId });
      expect(conversation).toMatchObject({ kind: 'user_club', counterpart: { type: 'club', person: null, club: { id: club.clubId } } });
      await say(ann, conversation.id, 'Is there parking?');

      const staffInbox = await inbox(writer, { asClubId: club.clubId });
      expect(staffInbox.data[0]).toMatchObject({ id: conversation.id, asClubId: club.clubId, unreadCount: 1, counterpart: { type: 'person', person: { id: ann.id } } });
      expect(await unread(owner, { asClubId: club.clubId })).toEqual({ conversations: 1, messages: 1, clubId: club.clubId });
      await request(http).get('/v1/conversations').query({ asClubId: club.clubId }).set(noPerm.auth).expect(403);
      await request(http).get('/v1/conversations').query({ asClubId: club.clubId }).set(otherOwner.auth).expect(403);
      await request(http).get(`/v1/conversations/${conversation.id}`).set(noPerm.auth).expect(403);
      await request(http).get(`/v1/conversations/${conversation.id}`).set(otherOwner.auth).expect(404);
      await request(http).get('/v1/conversations').set(owner.auth).expect(403); // club accounts read as a club

      // Staff with messaging (owner included) were notified; the manager without it was not.
      expect(await messageNotifications(owner)).toHaveLength(1);
      expect((await messageNotifications(writer))[0]).toMatchObject({ data: { conversationId: conversation.id, asClubId: club.clubId } });
      expect(await messageNotifications(noPerm)).toEqual([]);

      const reply = await say(writer, conversation.id, 'Yes, behind the gym.');
      expect(reply).toMatchObject({ sender: { type: 'club', userId: null, clubId: club.clubId }, mine: true });
      const annView = (await history(ann, conversation.id)).data[0]!;
      expect(annView).toMatchObject({ id: reply.id, sender: { type: 'club', userId: null, clubId: club.clubId }, mine: false, clientMessageId: null });
      expect(JSON.stringify(await history(ann, conversation.id))).not.toContain(writer.id);
      expect((await history(owner, conversation.id)).data[0]).toMatchObject({ id: reply.id, mine: true });

      // Read state is the club's: the owner reading clears it for every staff member.
      await read(owner, conversation.id);
      expect((await unread(writer, { asClubId: club.clubId })).messages).toBe(0);
      expect((await messageNotifications(ann))[0]).toMatchObject({ title: expect.stringContaining('Club'), data: { conversationId: conversation.id } });
    });

    it('a club opens a conversation only with explorers tied to it (Q-35)', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const { sessionId } = await makeSession(owner, club);
      const [stranger, fan, booker] = [await signUp('explorer', 'Stranger'), await signUp('explorer', 'Fan'), await signUp('explorer', 'Booker')];
      expect(problem(await open(owner, { userId: stranger.id, asClubId: club.clubId }).expect(403)).code).toBe('CANNOT_MESSAGE');
      await request(http).put(`/v1/clubs/${club.clubId}/follow`).set(fan.auth).expect(200);
      await book(booker, sessionId).expect(201);
      expect((await openWith(owner, { userId: fan.id, asClubId: club.clubId })).asClubId).toBe(club.clubId);
      await openWith(owner, { userId: booker.id, asClubId: club.clubId });
      await open(owner, { userId: fan.id }).expect(403); // a club account needs asClubId
      await open(fan, { userId: stranger.id, asClubId: club.clubId }).expect(403); // not staff
    });
  });

  describe('blocks (BR-MSG-3, BR-SAF-1, Q-34)', () => {
    it('a block makes the thread read-only and hides the person; new conversations look absent', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openWith(ann, { userId: bob.id });
      await say(ann, id, 'before');
      await block(bob, ann.id);
      for (const [who, other] of [
        [ann, bob],
        [bob, ann],
      ] as const) {
        expect(problem(await send(who, id, 'after').expect(403)).code).toBe('CANNOT_MESSAGE');
        await open(who, { userId: other.id }).expect(404);
        const shown = await view(who, id);
        expect(shown).toMatchObject({ canSend: false, counterpart: { type: 'person', person: null } });
        expect((await history(who, id)).data.map((m) => m.body)).toEqual(['before']);
      }
      await request(http).delete(`/v1/users/${ann.id}/block`).set(bob.auth).expect(204);
      await say(ann, id, 'after unblock');
    });

    it('blocking the person behind a club does not block the club inbox (Q-34)', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const ann = await signUp('explorer', 'Ann');
      await block(ann, owner.id);
      const { id } = await openWith(ann, { clubId: club.clubId });
      await say(ann, id, 'question');
      await say(owner, id, 'answer from the club');
      expect((await history(ann, id)).data.map((m) => m.body)).toEqual(['answer from the club', 'question']);
    });

    it('sends racing a block either land before it or are refused (20 rounds)', async () => {
      for (let round = 0; round < 20; round++) {
        const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
        const { id } = await openWith(ann, { userId: bob.id });
        const [sent] = await Promise.all([send(ann, id, `round ${round}`), block(bob, ann.id)]);
        expect([201, 403]).toContain(sent.status);
        await send(ann, id, 'after').expect(403);
      }
    });
  });

  describe('broadcasts (BR-MSG-6)', () => {
    it('reaches approved participants in their club conversations; muted ones get no push', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const first = await makeSession(owner, club, { capacity: 10 });
      const second = await fetchSecondSession(owner, first.activityId);
      const [a, b, c, pending, noPerm] = [
        await signUp('explorer', 'A'),
        await signUp('explorer', 'B'),
        await signUp('explorer', 'C'),
        await signUp('explorer', 'Pending'),
        await signUp('club', 'NoPerm'),
      ];
      await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
      await approve(owner.auth, a, first.sessionId);
      await approve(owner.auth, b, first.sessionId);
      await approve(owner.auth, c, second);
      await book(pending, first.sessionId).expect(201);
      // B already talks to the club, and muted that conversation.
      const existing = await openWith(b, { clubId: club.clubId });
      await request(http).put(`/v1/conversations/${existing.id}/mute`).set(b.auth).expect(200);

      const broadcast = (body: Record<string, string>, key?: string) => {
        const req = request(http).post(`/v1/activities/${first.activityId}/broadcasts`).set(owner.auth);
        if (key) req.set('Idempotency-Key', key);
        return req.send(body);
      };
      await request(http).post(`/v1/activities/${first.activityId}/broadcasts`).set(noPerm.auth).send({ body: 'x' }).expect(403);
      const key = randomUUID();
      const receipt = BroadcastReceipt.parse((await broadcast({ body: 'Wall closed Friday' }, key).expect(201)).body);
      expect(receipt).toMatchObject({ activityId: first.activityId, sessionId: null, recipientCount: 3 });
      const replay = await broadcast({ body: 'Wall closed Friday' }, key).expect(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body.id).toBe(receipt.id);

      for (const who of [a, b, c]) {
        const conversations = (await inbox(who)).data;
        expect(conversations).toHaveLength(1);
        expect(conversations[0]!.lastMessage).toMatchObject({ kind: 'broadcast', body: 'Wall closed Friday', sender: { type: 'club', userId: null } });
      }
      expect((await inbox(b)).data[0]!.id).toBe(existing.id);
      expect((await inbox(pending)).data).toEqual([]);
      expect(await messageNotifications(a)).toHaveLength(1);
      expect(await messageNotifications(b)).toEqual([]); // muted: message, no notification
      expect((await unread(owner, { asClubId: club.clubId })).messages).toBe(0); // the club's own messages are not unread for it

      const scoped = BroadcastReceipt.parse((await broadcast({ body: 'Session two only', sessionId: second }).expect(201)).body);
      expect(scoped.recipientCount).toBe(1);
      await broadcast({ body: 'x', sessionId: randomUUID() }).expect(404);
      await pool.query(`UPDATE activity_sessions SET status = 'cancelled' WHERE id = $1`, [second]);
      expect(problem(await broadcast({ body: 'x', sessionId: second }).expect(409)).code).toBe('SESSION_INVALID_STATE');
    });
  });

  describe('reports and suspension (BR-SAF-2, BR-SAF-4)', () => {
    it('the other side reports a message, even after a block; never its own side or an outsider', async () => {
      const [ann, bob, eve] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob'), await signUp('explorer', 'Eve')];
      const { id } = await openWith(ann, { userId: bob.id });
      const rude = await say(ann, id, 'rude');
      await block(bob, ann.id);
      const report = (who: Account, targetId: string) =>
        request(http).post('/v1/reports').set(who.auth).send({ targetType: 'message', targetId, reason: 'harassment' });
      expect((await report(bob, rude.id).expect(201)).body).toMatchObject({ targetType: 'message', targetId: rude.id, status: 'escalated' });
      expect(problem(await report(ann, rude.id).expect(422)).code).toBe('CANNOT_REPORT_SELF');
      await report(eve, rude.id).expect(404);
      await report(bob, randomUUID()).expect(404);
      const { rows } = await pool.query('SELECT club_id FROM reports WHERE target_id = $1', [rude.id]);
      expect(rows).toEqual([{ club_id: null }]);

      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const convo = await openWith(eve, { clubId: club.clubId });
      const fromEve = await say(eve, convo.id, 'spam spam');
      const fromClub = await say(owner, convo.id, 'reply');
      await report(owner, fromEve.id).expect(201);
      expect(problem(await report(owner, fromClub.id).expect(422)).code).toBe('CANNOT_REPORT_SELF');
      await report(eve, fromClub.id).expect(201);
    });

    it('a suspended club reads its inbox but cannot write, start or broadcast', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const { activityId, sessionId } = await makeSession(owner, club);
      const ann = await signUp('explorer', 'Ann');
      await approve(owner.auth, ann, sessionId);
      const { id } = await openWith(ann, { clubId: club.clubId });
      await say(ann, id, 'hello');
      await pool.query(`UPDATE clubs SET status = 'suspended' WHERE id = $1`, [club.clubId]);
      expect((await inbox(owner, { asClubId: club.clubId })).data[0]).toMatchObject({ id, canSend: false });
      expect(problem(await send(owner, id, 'still here').expect(403)).code).toBe('CANNOT_MESSAGE');
      expect(problem(await send(ann, id, 'anyone?').expect(403)).code).toBe('CANNOT_MESSAGE');
      expect((await view(ann, id)).canSend).toBe(false);
      expect(problem(await open(owner, { userId: ann.id, asClubId: club.clubId }).expect(403)).code).toBe('CANNOT_MESSAGE');
      const cast = await request(http).post(`/v1/activities/${activityId}/broadcasts`).set(owner.auth).send({ body: 'news' }).expect(403);
      expect(problem(cast).code).toBe('CANNOT_MESSAGE');
      await pool.query(`UPDATE clubs SET status = 'active' WHERE id = $1`, [club.clubId]);
      await say(owner, id, 'back');
    });
  });

  it('limits messages per minute and broadcasts per hour, per account', async () => {
    const limited = await createTestApp({ MESSAGE_RATE_LIMIT_PER_MINUTE: '2', BROADCAST_RATE_LIMIT_PER_HOUR: '1' });
    try {
      const server = limited.getHttpServer();
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openWith(ann, { userId: bob.id });
      const post = (who: Account) =>
        request(server).post(`/v1/conversations/${id}/messages`).set(who.auth).send({ clientMessageId: randomUUID(), body: 'hi' });
      await post(ann).expect(201);
      await post(ann).expect(201);
      const throttled = await post(ann).expect(429);
      expect(problem(throttled).code).toBe('RATE_LIMITED');
      expect(throttled.headers['retry-after']).toBeDefined();
      await post(bob).expect(201); // per account

      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const { activityId } = await makeSession(owner, club);
      const cast = () => request(server).post(`/v1/activities/${activityId}/broadcasts`).set(owner.auth).send({ body: 'news' });
      await cast().expect(201);
      expect(problem(await cast().expect(429)).code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });

  it('anonymization keeps messages for the other side, with the sender unavailable (Q-09)', async () => {
    const [leaver, stayer] = [await signUp('explorer', 'Leaver'), await signUp('explorer', 'Stayer')];
    const { id } = await openWith(leaver, { userId: stayer.id });
    await say(leaver, id, 'bye');
    await request(http).post('/v1/me/deletion').set(leaver.auth).send({ password: PASSWORD }).expect(200);
    await request(http).get('/v1/conversations').set(leaver.auth).expect(403); // the restricted session (BR-ACC-8)
    await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [leaver.id]);
    await app.get(AccountsService).anonymizeDueAccounts();
    const shown = await view(stayer, id);
    expect(shown).toMatchObject({ canSend: false, counterpart: { person: null } });
    expect((await history(stayer, id)).data[0]).toMatchObject({ body: 'bye', sender: { type: 'person', userId: leaver.id } });
  });

  /** A second session of the activity, a day after the first. */
  async function fetchSecondSession(owner: Account, activityId: string): Promise<string> {
    const start = new Date(Date.now() + 72 * 3_600_000);
    const res = await request(http)
      .post(`/v1/activities/${activityId}/sessions`)
      .set(owner.auth)
      .send({ startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(), timezone: 'Europe/Budapest' })
      .expect(201);
    return res.body.id as string;
  }
});
