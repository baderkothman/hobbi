import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { InMemoryMailTransport } from '@nestjs/mail';
import { OutboxRelay } from '@nestjs/outbox';
import {
  AuthResponse,
  ConversationView,
  MessageCreatedData,
  NotificationCreatedData,
  REALTIME_NAMESPACE,
  SessionList,
  type ServerEnvelope,
  type ServerEventName,
  UnreadCountsData,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { EVENT_LIMIT, INVALID_EVENT_LIMIT } from '../src/modules/realtime/realtime.gateway.js';
import { type Account, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

type Transport = 'websocket' | 'polling';
interface ConnectOptions {
  token?: string;
  headers?: Record<string, string>;
  transport?: Transport;
}
const TRUSTED_ORIGIN = 'http://localhost:3000';
const QUIET_MS = 300;

/**
 * WEBSOCKET_EVENTS.md, Tests: socket.io-client against the real app on a random port and the
 * `hobbi_test` database.
 */
describe('Realtime gateway (M8)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let base: string;
  const sockets: Socket[] = [];
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, makeSession, addManager, book } = fx;

  const tokenOf = (account: Account) => account.auth.Authorization!.slice('Bearer '.length);

  /** Resolves with the connected socket, or rejects with the `connect_error`. */
  const connect = (options: ConnectOptions) =>
    new Promise<Socket>((resolve, reject) => {
      const socket = io(`${base}${REALTIME_NAMESPACE}`, {
        transports: [options.transport ?? 'websocket'],
        auth: options.token ? { token: options.token } : {},
        extraHeaders: options.headers,
        reconnection: false,
        forceNew: true,
      });
      sockets.push(socket);
      socket.once('connect', () => resolve(socket));
      socket.once('connect_error', (error) => {
        socket.close();
        reject(error);
      });
    });
  const connectAs = (account: Account) => connect({ token: tokenOf(account) });

  const refusal = async (options: ConnectOptions) => {
    const error = (await connect(options).then(
      () => null,
      (e: unknown) => e,
    )) as { data?: { code?: string } } | null;
    return error?.data?.code ?? (error ? 'refused-without-code' : 'connected');
  };

  /** The next `event` matching `match`, within `ms`. */
  const next = <E extends ServerEventName>(socket: Socket, event: E, match: (e: ServerEnvelope<E>) => boolean = () => true, ms = 3000) =>
    new Promise<ServerEnvelope<E>>((resolve, reject) => {
      const name: string = event;
      const timer = setTimeout(() => {
        socket.off(name, listener);
        reject(new Error(`no ${event} within ${ms} ms`));
      }, ms);
      const listener = (raw: unknown) => {
        const envelope = raw as ServerEnvelope<E>;
        if (!match(envelope)) return;
        clearTimeout(timer);
        socket.off(name, listener);
        resolve(envelope);
      };
      socket.on(name, listener);
    });
  /** Collects every `event` for a quiet period. */
  const collect = async (socket: Socket, event: ServerEventName, ms = QUIET_MS) => {
    const seen: unknown[] = [];
    const listener = (envelope: unknown) => seen.push(envelope);
    socket.on(event, listener);
    await new Promise((resolve) => setTimeout(resolve, ms));
    socket.off(event, listener);
    return seen;
  };
  const disconnected = (socket: Socket, ms = 3000) =>
    new Promise<string>((resolve, reject) => {
      if (!socket.connected) return resolve('already');
      const timer = setTimeout(() => reject(new Error('still connected')), ms);
      socket.once('disconnect', (reason) => {
        clearTimeout(timer);
        resolve(reason);
      });
    });

  const openConversation = async (who: Account, body: Record<string, string>) =>
    ConversationView.parse((await request(http).post('/v1/conversations').set(who.auth).send(body).expect(200)).body);
  const send = (who: Account, conversationId: string, body: string) =>
    request(http).post(`/v1/conversations/${conversationId}/messages`).set(who.auth).send({ clientMessageId: randomUUID(), body }).expect(201);
  const signIn = async (account: Account, client: 'native' | 'web') => {
    const res = await request(http).post('/v1/auth/login').send({ email: account.email, password: PASSWORD, client }).expect(200);
    if (client === 'native') return { token: AuthResponse.parse(res.body).tokens!.accessToken, cookie: '' };
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('__Host-sid='))!.split(';')[0]!;
    return { token: '', cookie };
  };

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0, '127.0.0.1');
    http = app.getHttpServer();
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
    pool = app.get(PG_POOL);
    mail = app.get(MailTransportHolder).transport as InMemoryMailTransport;
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
  });
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close();
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users, clubs CASCADE');
    await clearOutbox(pool);
    await app.close();
  });

  describe('handshake', () => {
    it('accepts an access token, answers ping and sends the unread counts', async () => {
      const ann = await signUp('explorer', 'Ann');
      const socket = io(`${base}${REALTIME_NAMESPACE}`, { transports: ['websocket'], auth: { token: tokenOf(ann) }, reconnection: false, forceNew: true });
      sockets.push(socket);
      const counts = await next(socket, 'unread.counts');
      expect(UnreadCountsData.parse(counts.data)).toEqual({ notifications: 0, conversations: 0 });
      expect(counts.occurredAt).toMatch(/Z$/);
      const ack = await socket.timeout(2000).emitWithAck('ping', {});
      expect(typeof ack.serverTime).toBe('string');
    });

    it.each<Transport>(['websocket', 'polling'])('refuses missing and invalid handshakes (%s)', async (transport) => {
      expect(await refusal({ transport })).toBe('UNAUTHORIZED');
      expect(await refusal({ transport, token: 'not-a-jwt' })).toBe('UNAUTHORIZED');
    });

    it.each<Transport>(['websocket', 'polling'])('accepts a bearer token whatever Origin its client sends (%s, G-15)', async (transport) => {
      const ann = await signUp('explorer', 'Ann');
      // React Native's WebSocket sends an Origin; a bearer token is not an ambient credential.
      expect(await refusal({ transport, token: tokenOf(ann), headers: { Origin: 'http://localhost:3002' } })).toBe('connected');
      expect(await refusal({ transport, token: tokenOf(ann), headers: { Origin: 'https://evil.example' } })).toBe('connected');
      expect(await refusal({ transport, token: tokenOf(ann), headers: { Origin: TRUSTED_ORIGIN } })).toBe('connected');
    });

    it.each<Transport>(['websocket', 'polling'])('accepts the web session cookie from a trusted origin only (%s)', async (transport) => {
      const ann = await signUp('explorer', 'Ann');
      const { cookie } = await signIn(ann, 'web');
      expect(await refusal({ transport, headers: { Cookie: cookie, Origin: TRUSTED_ORIGIN } })).toBe('connected');
      expect(await refusal({ transport, headers: { Cookie: cookie, Origin: 'https://evil.example' } })).toBe('UNAUTHORIZED');
      // An invalid bearer token never falls back to the ambient cookie.
      expect(await refusal({ transport, token: 'not-a-jwt', headers: { Cookie: cookie, Origin: 'https://evil.example' } })).toBe('UNAUTHORIZED');
    });

    it('refuses suspended accounts and accounts awaiting deletion', async () => {
      const [sus, leaving] = [await signUp('explorer', 'Sus'), await signUp('explorer', 'Leaving')];
      await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [sus.id]);
      expect(await refusal({ token: tokenOf(sus) })).toBe('UNAUTHORIZED');
      const socket = await connectAs(leaving);
      const gone = next(socket, 'session.revoked');
      await request(http).post('/v1/me/deletion').set(leaving.auth).send({ password: PASSWORD }).expect(200);
      expect((await gone).data).toEqual({ reason: 'revoked' });
      await disconnected(socket);
      expect(await refusal({ token: tokenOf(leaving) })).toBe('UNAUTHORIZED'); // its own session is still live, but restricted
    });
  });

  describe('delivery and rooms', () => {
    it('message.created reaches both people (all their devices), never a third user', async () => {
      const [ann, bob, eve] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob'), await signUp('explorer', 'Eve')];
      const { id } = await openConversation(ann, { userId: bob.id });
      const [annPhone, annLaptop, bobSocket, eveSocket] = await Promise.all([connectAs(ann), connectAs(ann), connectAs(bob), connectAs(eve)]);
      const waits = [annPhone, annLaptop, bobSocket].map((s) => next(s, 'message.created'));
      const counts = next(bobSocket, 'unread.counts', (e) => 'notifications' in e.data && e.data.conversations === 1);
      const updated = next(bobSocket, 'conversation.updated');
      const eveSeen = collect(eveSocket, 'message.created', 800);
      const sent = (await send(ann, id, 'hello')).body as { id: string };
      const [phone, laptop, bobs] = await Promise.all(waits);
      for (const envelope of [phone, laptop, bobs]) expect(MessageCreatedData.parse(envelope.data).message.id).toBe(sent.id);
      expect(phone.data.message.mine).toBe(true);
      expect(bobs.data.message).toMatchObject({ mine: false, clientMessageId: null, body: 'hello' });
      expect((await updated).data).toMatchObject({ conversationId: id, unreadCount: 1, muted: false, asClubId: null });
      await counts;
      expect(await eveSeen).toEqual([]);

      const readEvent = next(annPhone, 'conversation.read');
      await request(http).post(`/v1/conversations/${id}/read`).set(bob.auth).send({}).expect(200);
      expect((await readEvent).data).toMatchObject({ conversationId: id, reader: { userId: bob.id }, lastReadMessageId: sent.id });
    });

    it('club messages reach the inbox room of staff with messaging only; removed managers leave it at once (BR-CLB-4)', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const [writer, noPerm, otherOwner] = [await signUp('club', 'Writer'), await signUp('club', 'NoPerm'), await signUp('club', 'OtherOwner')];
      await addManager(owner, club.clubId, writer, ['messaging']);
      await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
      await makeClub(otherOwner);
      const ann = await signUp('explorer', 'Ann');
      const { id } = await openConversation(ann, { clubId: club.clubId });
      const [ownerSocket, writerSocket, noPermSocket, otherSocket] = await Promise.all([connectAs(owner), connectAs(writer), connectAs(noPerm), connectAs(otherOwner)]);

      const ownerGets = next(ownerSocket, 'message.created');
      const writerGets = next(writerSocket, 'message.created');
      const clubCounts = next(writerSocket, 'unread.counts', (e) => 'clubId' in e.data && e.data.conversations === 1);
      const outsiders = [collect(noPermSocket, 'message.created', 800), collect(otherSocket, 'message.created', 800)];
      await send(ann, id, 'question');
      expect((await ownerGets).data.message).toMatchObject({ mine: false, sender: { type: 'person', userId: ann.id } });
      await writerGets;
      expect((await clubCounts).data).toEqual({ clubId: club.clubId, conversations: 1 });
      expect(await Promise.all(outsiders)).toEqual([[], []]);

      // Losing `messaging` evicts at once; so does removal.
      await request(http).patch(`/v1/clubs/${club.clubId}/managers/${writer.id}`).set(owner.auth).send({ permissions: ['bookings.manage'] }).expect(200);
      let writerSeen = collect(writerSocket, 'message.created', 800);
      await send(ann, id, 'after the permission change');
      expect(await writerSeen).toEqual([]);
      await request(http).patch(`/v1/clubs/${club.clubId}/managers/${writer.id}`).set(owner.auth).send({ permissions: ['messaging'] }).expect(200);
      const back = next(writerSocket, 'message.created');
      await send(ann, id, 'permission back');
      await back;
      await request(http).delete(`/v1/clubs/${club.clubId}/managers/${writer.id}`).set(owner.auth).expect(204);
      writerSeen = collect(writerSocket, 'message.created', 800);
      const ownerStill = next(ownerSocket, 'message.created', (e) => e.data.message.body === 'after removal');
      await send(ann, id, 'after removal');
      await ownerStill;
      expect(await writerSeen).toEqual([]);

      // The club's reply: the explorer sees the club, never the staff member.
      const annSocket = await connectAs(ann);
      const reply = next(annSocket, 'message.created');
      await send(owner, id, 'answer');
      expect((await reply).data.message).toMatchObject({ sender: { type: 'club', userId: null, clubId: club.clubId }, mine: false });
    });

    it('read indicators stop after a block', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openConversation(ann, { userId: bob.id });
      await send(ann, id, 'before the block');
      const annSocket = await connectAs(ann);
      await request(http).put(`/v1/users/${ann.id}/block`).set(bob.auth).expect(204);
      const seen = collect(annSocket, 'conversation.read', 800);
      await request(http).post(`/v1/conversations/${id}/read`).set(bob.auth).send({}).expect(200);
      expect(await seen).toEqual([]);
    });

    it('a block stops delivery between the two people', async () => {
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      const { id } = await openConversation(ann, { userId: bob.id });
      const bobSocket = await connectAs(bob);
      await request(http).put(`/v1/users/${ann.id}/block`).set(bob.auth).expect(204);
      const seen = collect(bobSocket, 'message.created', 800);
      await request(http).post(`/v1/conversations/${id}/messages`).set(ann.auth).send({ clientMessageId: randomUUID(), body: 'x' }).expect(403);
      expect(await seen).toEqual([]);
    });

    it('notification.created arrives after commit, through the outbox', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const { sessionId } = await makeSession(owner, club);
      const ann = await signUp('explorer', 'Ann');
      const ownerSocket = await connectAs(owner);
      await book(ann, sessionId).expect(201);
      const created = next(ownerSocket, 'notification.created');
      const counts = next(ownerSocket, 'unread.counts', (e) => 'notifications' in e.data && e.data.notifications === 1);
      await app.get(OutboxRelay).runOnce();
      expect(NotificationCreatedData.parse((await created).data).notification).toMatchObject({ type: 'booking.requested', data: { sessionId } });
      await counts;
    });
  });

  describe('client events and limits', () => {
    it('refuses unknown and malformed events, then disconnects after repeated refusals', async () => {
      const ann = await signUp('explorer', 'Ann');
      const socket = await connectAs(ann);
      expect(await socket.timeout(2000).emitWithAck('join', { room: 'club:x:inbox' })).toEqual({ error: { code: 'UNKNOWN_EVENT' } });
      expect(await socket.timeout(2000).emitWithAck('ping', { extra: true })).toEqual({ error: { code: 'INVALID_PAYLOAD' } });
      const gone = disconnected(socket);
      for (let i = 2; i < INVALID_EVENT_LIMIT; i++) socket.emit('nope', {}, () => undefined);
      expect(await gone).toBe('io server disconnect');
    });

    it(`allows ${EVENT_LIMIT} events per window`, async () => {
      const ann = await signUp('explorer', 'Ann');
      const socket = await connectAs(ann);
      const acks = await Promise.all(Array.from({ length: EVENT_LIMIT + 1 }, () => socket.timeout(2000).emitWithAck('ping', {})));
      expect(acks.slice(0, EVENT_LIMIT).every((a) => typeof a.serverTime === 'string')).toBe(true);
      expect(acks.at(-1)).toEqual({ error: { code: 'RATE_LIMITED' } });
    });

    it('drops payloads over 16 KB', async () => {
      const ann = await signUp('explorer', 'Ann');
      const socket = await connectAs(ann);
      const gone = disconnected(socket);
      socket.emit('ping', { padding: 'x'.repeat(20 * 1024) });
      await gone;
    });
  });

  describe('revocation', () => {
    it('logout and session revocation disconnect only the sockets of the ended session', async () => {
      const ann = await signUp('explorer', 'Ann');
      const [phone, laptop, web] = [await signIn(ann, 'native'), await signIn(ann, 'native'), await signIn(ann, 'web')];
      const phoneSocket = await connect({ token: phone.token });
      const laptopSocket = await connect({ token: laptop.token });
      const webSocket = await connect({ headers: { Cookie: web.cookie, Origin: TRUSTED_ORIGIN } });

      const phoneRevoked = next(phoneSocket, 'session.revoked');
      await request(http).post('/v1/auth/logout').set({ Authorization: `Bearer ${phone.token}` }).send({}).expect(204);
      expect((await phoneRevoked).data).toEqual({ reason: 'logout' });
      await disconnected(phoneSocket);
      expect(laptopSocket.connected && webSocket.connected).toBe(true);

      const sessions = SessionList.parse((await request(http).get('/v1/auth/sessions').set({ Authorization: `Bearer ${laptop.token}` }).expect(200)).body);
      const webSession = sessions.data.find((s) => s.kind === 'web')!;
      const webRevoked = next(webSocket, 'session.revoked');
      await request(http).delete(`/v1/auth/sessions/${webSession.id}`).set({ Authorization: `Bearer ${laptop.token}` }).expect(204);
      expect((await webRevoked).data).toEqual({ reason: 'revoked' });
      await disconnected(webSocket);
      expect(laptopSocket.connected).toBe(true);
      expect(await refusal({ token: phone.token })).toBe('UNAUTHORIZED');
    });

    it('a password change disconnects the other sessions', async () => {
      const ann = await signUp('explorer', 'Ann');
      const other = await signIn(ann, 'native');
      const otherSocket = await connect({ token: other.token });
      const ownSocket = await connectAs(ann);
      const revoked = next(otherSocket, 'session.revoked');
      await request(http)
        .post('/v1/auth/password/change')
        .set(ann.auth)
        .send({ currentPassword: PASSWORD, newPassword: 'another-horse-battery' })
        .expect((res) => expect([200, 204]).toContain(res.status));
      expect((await revoked).data).toEqual({ reason: 'password_changed' });
      expect(ownSocket.connected).toBe(true);
    });
  });

  describe('token expiry', () => {
    let shortApp: NestExpressApplication;
    let shortBase: string;
    beforeAll(async () => {
      shortApp = await createTestApp({ AUTH_ACCESS_TOKEN_TTL: '2s' });
      await shortApp.listen(0, '127.0.0.1');
      shortBase = `http://127.0.0.1:${(shortApp.getHttpServer().address() as AddressInfo).port}`;
    });
    afterAll(async () => {
      await shortApp.close();
    });

    it('disconnects a native socket when its access token expires', async () => {
      const email = `rt-${randomUUID().slice(0, 8)}@example.com`;
      const res = await request(shortApp.getHttpServer())
        .post('/v1/auth/register')
        .send({ accountType: 'explorer', email, password: PASSWORD, displayName: 'Short', dateOfBirth: '1990-03-04', client: 'native' })
        .expect(201);
      const token = AuthResponse.parse(res.body).tokens!.accessToken;
      const socket = io(`${shortBase}${REALTIME_NAMESPACE}`, { transports: ['websocket'], auth: { token }, reconnection: false, forceNew: true });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      const revoked = next(socket, 'session.revoked', () => true, 5000);
      expect((await revoked).data).toEqual({ reason: 'token_expired' });
      await disconnected(socket);
    });
  });
});
