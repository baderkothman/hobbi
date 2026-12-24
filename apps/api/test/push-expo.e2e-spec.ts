import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { OutboxRelay } from '@nestjs/outbox';
import { BookingView } from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { DRIZZLE, PG_POOL, type Transaction } from '../src/database/database.module.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { bookingFixtures } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

interface Received {
  authorization: string | undefined;
  contentType: string | undefined;
  body: Array<{ to: string; title: string; body: string; data: Record<string, string> }>;
}

const ACCESS_TOKEN = 'test-expo-access-token-0123456789';
const GOOD = 'ExponentPushToken[goodgoodgoodgoodgood01]';
const GONE = 'ExponentPushToken[gonegonegonegonegone01]';

/**
 * The real Expo transport against a local stand-in for the Expo Push Service: request format,
 * bearer token, retry with backoff on 5xx and 429, dead letters on other 4xx, and devices disabled
 * when a ticket says `DeviceNotRegistered` (BR-NTF-4). Nothing leaves the machine.
 */
describe('Expo push delivery through the outbox (Q-11, BR-NTF-4)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  let server: Server;
  const received: Received[] = [];
  let answer: (body: Received['body']) => { status: number; json?: unknown } = () => ({ status: 500 });
  const fx = bookingFixtures(() => ({ http, pool, mail }));

  const readJson = (req: IncomingMessage) =>
    new Promise<unknown>((resolve) => {
      let data = '';
      req.on('data', (chunk: Buffer) => (data += chunk.toString('utf8')));
      req.on('end', () => resolve(JSON.parse(data || 'null')));
    });

  beforeAll(async () => {
    server = createServer(async (req, res) => {
      const body = (await readJson(req)) as Received['body'];
      received.push({ authorization: req.headers.authorization, contentType: req.headers['content-type'], body });
      const { status, json } = answer(body);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json ?? { errors: [{ code: 'TEST', message: 'scripted' }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    app = await createTestApp({ PUSH_TRANSPORT: 'expo', EXPO_PUSH_URL: `http://127.0.0.1:${port}/--/api/v2/push/send`, EXPO_ACCESS_TOKEN: ACCESS_TOKEN });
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
    await new Promise((resolve) => server.close(resolve));
  });

  const relay = () => app.get(OutboxRelay).runOnce();
  /** The relay waits out the backoff; tests make the retried message due now instead. */
  const dueNow = () => pool.query('UPDATE outbox.messages SET available_at = 0');

  it('retries 5xx and 429, then delivers; DeviceNotRegistered disables only that device; 4xx dead-letters', async () => {
    const owner = await fx.signUp('club');
    const club = await fx.makeClub(owner);
    const explorer = await fx.signUp();
    for (const expoPushToken of [GOOD, GONE]) {
      await request(http).post('/v1/push-devices').set(explorer.auth).send({ expoPushToken, platform: 'ios' }).expect(200);
    }
    const { sessionId } = await fx.makeSession(owner, club, { title: 'Sunrise yoga' });
    const booking = BookingView.parse((await fx.book(explorer, sessionId).expect(201)).body);
    await relay(); // the owner's booking.requested: no device, nothing sent
    expect(received).toHaveLength(0);
    await request(http).post(`/v1/bookings/${booking.id}/approve`).set(owner.auth).expect(200);

    answer = () => ({ status: 503 });
    expect(await relay()).toMatchObject({ retried: 1, published: 0 });
    answer = () => ({ status: 429 });
    await dueNow();
    expect(await relay()).toMatchObject({ retried: 1, published: 0 });
    answer = (body) => ({
      status: 200,
      json: { data: body.map((m) => (m.to === GONE ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'ticket-1' })) },
    });
    await dueNow();
    expect(await relay()).toMatchObject({ published: 1 });

    const last = received.at(-1)!;
    expect(last.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(last.contentType).toBe('application/json');
    expect(last.body.map((m) => m.to).sort()).toEqual([GONE, GOOD].sort());
    expect(last.body[0]).toMatchObject({ title: 'Booking approved', body: 'Sunrise yoga', data: { type: 'booking.approved', bookingId: booking.id } });
    const devices = await pool.query<{ expo_push_token: string; disabled: boolean }>(
      'SELECT expo_push_token, disabled_at IS NOT NULL AS disabled FROM push_devices WHERE user_id = $1 ORDER BY expo_push_token',
      [explorer.id],
    );
    expect(Object.fromEntries(devices.rows.map((r) => [r.expo_push_token, r.disabled]))).toEqual({ [GONE]: true, [GOOD]: false });
    expect(await relay()).toMatchObject({ claimed: 0 }); // delivered once

    // A refused request (400) is permanent: dead-lettered without retries.
    answer = () => ({ status: 400 });
    await request(http).post(`/v1/bookings/${booking.id}/cancel`).set(owner.auth).send({ reason: 'Rain' }).expect(200);
    const before = received.length;
    expect(await relay()).toMatchObject({ deadLettered: 1 });
    expect(received.length).toBe(before + 1);
    expect(received.at(-1)!.body.map((m) => m.to)).toEqual([GOOD]); // the disabled device is skipped
    const dead = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM outbox.dead_letters');
    expect(dead.rows[0]!.n).toBe(1);
    // Dead letters carry ids only: no tokens, names, text or contact data.
    const letters = JSON.stringify((await pool.query('SELECT payload FROM outbox.dead_letters')).rows);
    expect(letters).not.toContain('ExponentPushToken');
    expect(letters).not.toMatch(/@example\.com|Sunrise yoga/);
  });

  it('a failure on a later Expo request never re-sends the requests Expo already accepted', async () => {
    // 60 recipients × 2 devices = 120 messages in one outbox message: two Expo requests.
    const { rows: users } = await pool.query<{ id: string }>(
      `INSERT INTO users (email, account_type) SELECT 'bulk-' || g || '-' || gen_random_uuid() || '@example.com', 'explorer' FROM generate_series(1, 60) g RETURNING id`,
    );
    await pool.query(`INSERT INTO user_profiles (user_id, display_name) SELECT unnest($1::uuid[]), 'Bulk'`, [users.map((u) => u.id)]);
    await pool.query(
      `INSERT INTO push_devices (user_id, expo_push_token, platform)
       SELECT u, 'ExponentPushToken[bulk' || replace(u::text, '-', '') || d || ']', 'android' FROM unnest($1::uuid[]) u, generate_series(1, 2) d`,
      [users.map((u) => u.id)],
    );
    await app.get(DRIZZLE).transaction((tx: Transaction) =>
      app.get(NotificationsService).toUsers(tx, users.map((u) => u.id), { type: 'announcement', title: 'Bulk', body: 'Hello', data: {} }, null),
    );
    let call = 0;
    answer = (body) => {
      call++;
      return call === 2 ? { status: 503 } : { status: 200, json: { data: body.map(() => ({ status: 'ok' })) } };
    };
    const start = received.length;
    await relay(); // request 1 accepted, request 2 fails → retried
    await dueNow();
    await relay();
    const tokens = received.slice(start).filter((_, i) => i !== 1).flatMap((r) => r.body.map((m) => m.to));
    expect(received.length - start).toBe(3);
    expect(tokens).toHaveLength(120);
    expect(new Set(tokens).size).toBe(120); // every device exactly once
    for (const r of received.slice(start)) expect(r.body.length).toBeLessThanOrEqual(100);
  });
});
