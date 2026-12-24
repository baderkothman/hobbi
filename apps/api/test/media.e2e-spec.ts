import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { StorageDisk } from '@nestjs/storage';
import {
  AuthResponse,
  InitiateUploadResponse,
  MediaView,
  MeResponse,
  ModerationCasePage,
  ModerationCaseView,
  ProblemDetails,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { MediaSweeper } from '../src/modules/media/media.sweeper.js';
import { readOrientation } from '../src/modules/media/strip-metadata.js';
import { fixtures } from './support/media-fixtures.js';
import { createTestApp } from './support/test-app.js';

const PASSWORD = 'correct-horse-battery';
const problem = (res: request.Response) => ProblemDetails.parse(res.body);

describe('Media and moderation (M2)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let disk: StorageDisk;
  let admin: { Authorization: string };

  const signUp = async () => {
    const res = await request(http)
      .post('/v1/auth/register')
      .send({
        accountType: 'explorer',
        email: `media-${randomUUID().slice(0, 8)}@example.com`,
        password: PASSWORD,
        displayName: 'Mia',
        dateOfBirth: '1992-02-02',
        client: 'native',
      })
      .expect(201);
    const body = AuthResponse.parse(res.body);
    return { id: body.user.id, auth: { Authorization: `Bearer ${body.tokens!.accessToken}` } };
  };

  const initiate = async (auth: Record<string, string>, bytes: Buffer, contentType = 'image/png') =>
    InitiateUploadResponse.parse(
      (await request(http).post('/v1/media/uploads').set(auth).send({ purpose: 'avatar', contentType, sizeBytes: bytes.length }).expect(201))
        .body,
    );

  /** initiate → PUT to the presigned URL → complete. */
  const upload = async (auth: Record<string, string>, bytes: Buffer, contentType = 'image/png') => {
    const started = await initiate(auth, bytes, contentType);
    const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(bytes) });
    expect(put.status).toBe(200);
    const done = await request(http).post(`/v1/media/${started.media.id}/complete`).set(auth).expect(200);
    return MediaView.parse(done.body);
  };

  const storageKeyOf = async (mediaId: string) =>
    (await pool.query<{ storage_key: string }>('SELECT storage_key FROM media WHERE id = $1', [mediaId])).rows[0]!.storage_key;

  const caseFor = async (mediaId: string, kind = 'initial') =>
    (await pool.query<{ id: string }>('SELECT id FROM moderation_cases WHERE media_id = $1 AND kind = $2', [mediaId, kind])).rows[0]!.id;

  beforeAll(async () => {
    app = await createTestApp();
    http = app.getHttpServer();
    pool = app.get(PG_POOL);
    disk = app.get(StorageDisk);
    await pool.query('TRUNCATE users CASCADE');
    const a = await signUp();
    await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [a.id]);
    admin = a.auth;
  });
  afterAll(async () => {
    await pool.query('TRUNCATE users CASCADE');
    await app.close();
  });

  describe('upload and validation (BR-MED-1/2)', () => {
    it('validates a real upload and queues it for moderation, visible only to its owner', async () => {
      const owner = await signUp();
      const other = await signUp();
      const png = fixtures.png(640, 480);
      const started = await initiate(owner.auth, png);
      expect(started.media).toMatchObject({ status: 'awaiting_upload', url: null });
      expect(started.upload.headers).toMatchObject({ 'content-type': 'image/png' });

      const early = await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(422);
      expect(problem(early).code).toBe('UPLOAD_NOT_FOUND');

      await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(png) });
      const done = MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(200)).body);
      expect(done).toMatchObject({ status: 'pending_moderation', width: 640, height: 480 });
      // Idempotent once validated.
      await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(200);

      const mine = MediaView.parse((await request(http).get(`/v1/media/${done.id}`).set(owner.auth).expect(200)).body);
      const download = await fetch(mine.url!);
      expect(download.status).toBe(200);
      expect(Buffer.from(await download.arrayBuffer()).equals(png)).toBe(true);

      await request(http).get(`/v1/media/${done.id}`).set(other.auth).expect(404);
      await request(http).get(`/v1/media/${done.id}`).expect(404);
      // Optional auth: bad credentials are refused rather than silently treated as anonymous.
      const bad = await request(http).get(`/v1/media/${done.id}`).set('Authorization', 'Bearer not-a-token').expect(401);
      expect(problem(bad).code).toBe('UNAUTHENTICATED');
      // The object itself is never publicly readable.
      const key = await storageKeyOf(done.id);
      expect((await fetch(`http://127.0.0.1:9000/hobbi-test/${key}`)).status).toBe(403);
    });

    it('rejects disguised content, deletes the object, and refuses to complete twice', async () => {
      const owner = await signUp();
      const html = Buffer.from('<html><script>alert(document.cookie)</script></html>'.padEnd(64, ' '));
      const started = await initiate(owner.auth, html, 'image/png');
      await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(html) });
      const res = await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(422);
      expect(problem(res)).toMatchObject({ code: 'MEDIA_VALIDATION_FAILED', detail: 'The file content does not match the declared type.' });
      expect(await disk.exists(await storageKeyOf(started.media.id))).toBe(false);
      const again = await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(409);
      expect(problem(again).code).toBe('MEDIA_INVALID_STATE');
    });

    it('strips location and other metadata on upload, keeping orientation (Q-23)', async () => {
      const owner = await signUp();
      for (const [contentType, original] of [
        ['image/jpeg', fixtures.jpegWithMetadata(1200, 900, 6)],
        ['image/png', fixtures.pngWithMetadata(64, 32, 6)],
      ] as const) {
        const media = await upload(owner.auth, original, contentType);
        const stored = Buffer.from(await (await fetch(media.url!)).arrayBuffer());
        expect(stored.toString('latin1')).not.toContain('SECRET');
        expect(stored.length).toBeLessThan(original.length);
        expect(media.sizeBytes).toBe(stored.length);
        const exif = contentType === 'image/jpeg' ? stored.indexOf(Buffer.from('Exif\0\0', 'latin1')) + 6 : stored.indexOf(Buffer.from('eXIf', 'latin1')) + 4;
        expect(readOrientation(stored.subarray(exif))).toBe(6);
      }
    });

    it('parallel completes of one upload (double tap, retry) leave one valid, stripped object', async () => {
      const owner = await signUp();
      for (let round = 0; round < 3; round++) {
        const original = fixtures.jpegWithMetadata(640, 480, 6);
        const started = await initiate(owner.auth, original, 'image/jpeg');
        await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(original) });
        const results = await Promise.all(
          [1, 2, 3].map(() => request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth)),
        );
        expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
        const { rows } = await pool.query('SELECT status, size_bytes::int AS size, storage_key FROM media WHERE id = $1', [started.media.id]);
        expect(rows[0].status).toBe('pending_moderation');
        const stored = await disk.getBuffer(rows[0].storage_key);
        expect(stored.length).toBe(rows[0].size);
        expect(stored.toString('latin1')).not.toContain('SECRET');
      }
    });

    it('a re-upload to the old URL after completion cannot replace the validated object', async () => {
      const owner = await signUp();
      const original = fixtures.jpegWithMetadata(640, 480, 6);
      const started = await initiate(owner.auth, original, 'image/jpeg');
      const put = () => fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(original) });
      await put();
      const done = MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(200)).body);
      // The presigned URL is still valid: re-send the original bytes, GPS and all.
      expect((await put()).status).toBe(200);
      await request(http).post(`/v1/media/${done.id}/complete`).set(owner.auth).expect(200);
      const stored = Buffer.from(await (await fetch(MediaView.parse((await request(http).get(`/v1/media/${done.id}`).set(owner.auth)).body).url!)).arrayBuffer());
      expect(stored.toString('latin1')).not.toContain('SECRET');
      expect(stored.length).toBe(done.sizeBytes);
    });

    it('approved media is public only for public purposes (deny by default)', async () => {
      const owner = await signUp();
      const other = await signUp();
      const media = await upload(owner.auth, fixtures.png(32, 32));
      await request(http).post(`/v1/admin/moderation-cases/${await caseFor(media.id)}/approve`).set(admin).expect(200);
      await request(http).get(`/v1/media/${media.id}`).set(other.auth).expect(200);
      // The same approved row under a purpose without a public rule (e.g. a verification document).
      await pool.query(`UPDATE media SET purpose = 'verification_document' WHERE id = $1`, [media.id]);
      await request(http).get(`/v1/media/${media.id}`).set(other.auth).expect(404);
      await request(http).get(`/v1/media/${media.id}`).expect(404);
      await request(http).get(`/v1/media/${media.id}`).set(owner.auth).expect(200);
    });

    it('rejects a stored size that differs from the declared size, and oversized images', async () => {
      const owner = await signUp();
      const declared = fixtures.png(100, 100);
      const started = await initiate(owner.auth, declared);
      // Simulate a store that accepted a different body than the one signed for.
      await disk.put(await storageKeyOf(started.media.id), Buffer.concat([declared, Buffer.alloc(10)]), { contentType: 'image/png' });
      const res = await request(http).post(`/v1/media/${started.media.id}/complete`).set(owner.auth).expect(422);
      expect(problem(res).detail).toMatch(/size/);

      const huge = fixtures.png(9000, 10);
      const s2 = await initiate(owner.auth, huge);
      await fetch(s2.upload.url, { method: 'PUT', headers: s2.upload.headers, body: new Uint8Array(huge) });
      const r2 = await request(http).post(`/v1/media/${s2.media.id}/complete`).set(owner.auth).expect(422);
      expect(problem(r2).detail).toMatch(/8192/);
    });

    it('enforces purpose rules and authentication', async () => {
      const owner = await signUp();
      const video = await request(http).post('/v1/media/uploads').set(owner.auth).send({ purpose: 'avatar', contentType: 'video/mp4', sizeBytes: 1000 }).expect(422);
      expect(problem(video).code).toBe('MEDIA_TYPE_NOT_ALLOWED');
      const big = await request(http).post('/v1/media/uploads').set(owner.auth).send({ purpose: 'avatar', contentType: 'image/png', sizeBytes: 11 * 1024 * 1024 }).expect(422);
      expect(problem(big).code).toBe('MEDIA_TOO_LARGE');
      // Purposes are opened by the milestone that owns them; only post and story (M9) take video.
      await request(http).post('/v1/media/uploads').set(owner.auth).send({ purpose: 'post', contentType: 'video/mp4', sizeBytes: 10 }).expect(201);
      expect(problem(await request(http).post('/v1/media/uploads').set(owner.auth).send({ purpose: 'avatar', contentType: 'video/mp4', sizeBytes: 10 }).expect(422)).code).toBe('MEDIA_TYPE_NOT_ALLOWED');
      await request(http).post('/v1/media/uploads').send({ purpose: 'avatar', contentType: 'image/png', sizeBytes: 10 }).expect(401);
    });

    it('Idempotency-Key: a retry gets the same upload (same media, same URL), another body is refused', async () => {
      const owner = await signUp();
      const key = `upload-${Date.now()}`;
      const start = (sizeBytes: number) =>
        request(http).post('/v1/media/uploads').set(owner.auth).set('Idempotency-Key', key).send({ purpose: 'avatar', contentType: 'image/png', sizeBytes });
      const first = await start(1000).expect(201);
      const again = await start(1000).expect(201);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.media.id).toBe(first.body.media.id);
      expect(again.body.upload.url).toBe(first.body.upload.url);
      expect(problem(await start(2000).expect(422)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM media WHERE owner_user_id = $1', [owner.id]);
      expect(rows[0].n).toBe(1);
    });
  });

  describe('moderation (BR-MED-3/6, BR-ADM-1/2)', () => {
    it('admin approval makes media visible to others and is audit-logged; non-admins are refused', async () => {
      const owner = await signUp();
      const other = await signUp();
      const media = await upload(owner.auth, fixtures.jpeg(800, 600), 'image/jpeg');
      const caseId = await caseFor(media.id);

      await request(http).get('/v1/admin/moderation-cases').set(owner.auth).expect(403);
      await request(http).post(`/v1/admin/moderation-cases/${caseId}/approve`).set(owner.auth).expect(403);

      const viewed = ModerationCaseView.parse((await request(http).get(`/v1/admin/moderation-cases/${caseId}`).set(admin).expect(200)).body);
      expect(viewed).toMatchObject({ status: 'open', kind: 'initial', media: { id: media.id, ownerUserId: owner.id, width: 800 } });
      expect((await fetch(viewed.media.url!)).status).toBe(200);

      const approve = await request(http).post(`/v1/admin/moderation-cases/${caseId}/approve`).set(admin).set('X-Request-Id', 'req-approve-0001').expect(200);
      expect(ModerationCaseView.parse(approve.body).status).toBe('approved');
      const seen = MediaView.parse((await request(http).get(`/v1/media/${media.id}`).set(other.auth).expect(200)).body);
      expect(seen).toMatchObject({ status: 'approved', failureReason: null });
      expect(seen.url).toBeTruthy();

      const again = await request(http).post(`/v1/admin/moderation-cases/${caseId}/approve`).set(admin).expect(409);
      expect(problem(again).code).toBe('CASE_NOT_OPEN');

      const { rows } = await pool.query(`SELECT action, target_id, request_id, actor_role FROM audit_logs WHERE target_id = $1`, [caseId]);
      expect(rows).toEqual([{ action: 'moderation.case.approved', target_id: caseId, request_id: 'req-approve-0001', actor_role: 'admin' }]);
    });

    it('reject → one appeal → escalate → final rejection', async () => {
      const owner = await signUp();
      const other = await signUp();
      const media = await upload(owner.auth, fixtures.webpVp8x(300, 300), 'image/webp');
      const initial = await caseFor(media.id);

      await request(http).post(`/v1/admin/moderation-cases/${initial}/reject`).set(admin).send({ reason: 'Not allowed in avatars.' }).expect(200);
      const rejected = MediaView.parse((await request(http).get(`/v1/media/${media.id}`).set(owner.auth).expect(200)).body);
      expect(rejected.status).toBe('rejected');
      expect(rejected.url).toBeTruthy();
      await request(http).get(`/v1/media/${media.id}`).set(other.auth).expect(404);

      const appealed = MediaView.parse(
        (await request(http).post(`/v1/media/${media.id}/appeals`).set(owner.auth).send({ statement: 'This is my face, nothing else.' }).expect(201)).body,
      );
      expect(appealed).toMatchObject({ status: 'pending_moderation', appealStatus: 'open' });
      await request(http).post(`/v1/media/${media.id}/appeals`).set(other.auth).send({ statement: 'Not my media at all.' }).expect(404);

      const appealCase = await caseFor(media.id, 'appeal');
      const queue = ModerationCasePage.parse((await request(http).get('/v1/admin/moderation-cases?kind=appeal').set(admin).expect(200)).body);
      expect(queue.data.map((c) => c.id)).toContain(appealCase);

      await request(http).post(`/v1/admin/moderation-cases/${appealCase}/escalate`).set(admin).send({ note: 'Second opinion needed.' }).expect(200);
      const escalatedQueue = ModerationCasePage.parse((await request(http).get('/v1/admin/moderation-cases?status=escalated').set(admin)).body);
      expect(escalatedQueue.data.map((c) => c.id)).toContain(appealCase);
      await request(http).post(`/v1/admin/moderation-cases/${appealCase}/escalate`).set(admin).send({ note: 'Again?' }).expect(409);
      await request(http).post(`/v1/admin/moderation-cases/${appealCase}/reject`).set(admin).send({ reason: 'Upheld on review.' }).expect(200);

      const final = await request(http).post(`/v1/media/${media.id}/appeals`).set(owner.auth).send({ statement: 'Please look one more time.' }).expect(409);
      expect(problem(final).code).toBe('APPEAL_NOT_ALLOWED');
      const { rows } = await pool.query(`SELECT action FROM audit_logs WHERE target_id IN ($1, $2) ORDER BY created_at`, [initial, appealCase]);
      expect(rows.map((r) => r.action)).toEqual(['moderation.case.rejected', 'moderation.case.escalated', 'moderation.case.rejected']);
    });

    it('pages the queue oldest-first with signed cursors bound to the filters', async () => {
      await pool.query(`UPDATE moderation_cases SET status = 'approved' WHERE status IN ('open', 'escalated')`);
      const owner = await signUp();
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await upload(owner.auth, fixtures.png(10 + i, 10))).id);

      const first = ModerationCasePage.parse((await request(http).get('/v1/admin/moderation-cases?limit=2').set(admin).expect(200)).body);
      expect(first.data.map((c) => c.media.id)).toEqual(ids.slice(0, 2));
      expect(first.page.hasMore).toBe(true);
      const second = ModerationCasePage.parse(
        (await request(http).get(`/v1/admin/moderation-cases?limit=2&cursor=${first.page.nextCursor}`).set(admin).expect(200)).body,
      );
      expect(second.data.map((c) => c.media.id)).toEqual([ids[2]]);
      expect(second.page).toEqual({ hasMore: false, nextCursor: null });

      const replayed = await request(http).get(`/v1/admin/moderation-cases?status=approved&cursor=${first.page.nextCursor}`).set(admin).expect(400);
      expect(problem(replayed).code).toBe('INVALID_CURSOR');
    });
  });

  describe('avatars and deletion', () => {
    it('sets an own validated avatar, refuses others and failed media, and clears it on delete', async () => {
      const owner = await signUp();
      const other = await signUp();
      const mine = await upload(owner.auth, fixtures.png(256, 256));
      const theirs = await upload(other.auth, fixtures.png(256, 256));

      const me = MeResponse.parse((await request(http).patch('/v1/me').set(owner.auth).send({ avatarMediaId: mine.id }).expect(200)).body);
      expect(me.avatar).toMatchObject({ mediaId: mine.id, status: 'pending_moderation' });
      expect(me.avatar!.url).toBeTruthy();

      const stolen = await request(http).patch('/v1/me').set(owner.auth).send({ avatarMediaId: theirs.id }).expect(422);
      expect(problem(stolen).code).toBe('INVALID_AVATAR');
      await request(http).patch('/v1/me').set(owner.auth).send({ avatarMediaId: randomUUID() }).expect(422);

      await request(http).delete(`/v1/media/${mine.id}`).set(other.auth).expect(404);
      await request(http).delete(`/v1/media/${mine.id}`).set(owner.auth).expect(204);
      expect(await disk.exists(await storageKeyOf(mine.id))).toBe(false);
      await request(http).get(`/v1/media/${mine.id}`).set(owner.auth).expect(404);
      expect(MeResponse.parse((await request(http).get('/v1/me').set(owner.auth)).body).avatar).toBeNull();
    });
  });

  describe('sweeps', () => {
    it('fails stale uploads and purges rejected media past the appeal window', async () => {
      const owner = await signUp();
      const stale = await initiate(owner.auth, fixtures.png(10, 10));
      await pool.query(`UPDATE media SET upload_expires_at = now() - interval '2 hours' WHERE id = $1`, [stale.media.id]);

      const old = await upload(owner.auth, fixtures.png(20, 20));
      await request(http).post(`/v1/admin/moderation-cases/${await caseFor(old.id)}/reject`).set(admin).send({ reason: 'Nope.' }).expect(200);
      await pool.query(`UPDATE media SET moderated_at = now() - interval '31 days' WHERE id = $1`, [old.id]);
      const oldKey = await storageKeyOf(old.id);

      // An orphaned staging object (e.g. a late re-upload) older than two hours is swept too.
      const orphan = `uploads/${owner.id}/orphan-${randomUUID()}`;
      await disk.put(orphan, Buffer.from('x'));
      const sweeper = app.get(MediaSweeper) as unknown as { sweepStaging: () => Promise<number> };
      const realNow = Date.now;
      Date.now = () => realNow() + 3 * 3_600_000;
      try {
        expect(await sweeper.sweepStaging()).toBeGreaterThanOrEqual(1);
      } finally {
        Date.now = realNow;
      }
      expect(await disk.exists(orphan)).toBe(false);

      const result = await app.get(MediaSweeper).run();
      expect(result.expired).toBeGreaterThanOrEqual(1);
      expect(result.purged).toBeGreaterThanOrEqual(1);
      const { rows } = await pool.query(`SELECT id, status FROM media WHERE id IN ($1, $2)`, [stale.media.id, old.id]);
      expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({ [stale.media.id]: 'failed', [old.id]: 'deleted' });
      expect(await disk.exists(oldKey)).toBe(false);
    });

    it('account anonymization deletes the account media and its objects', async () => {
      const owner = await signUp();
      const media = await upload(owner.auth, fixtures.png(64, 64));
      await request(http).patch('/v1/me').set(owner.auth).send({ avatarMediaId: media.id }).expect(200);
      const key = await storageKeyOf(media.id);
      await request(http).post('/v1/me/deletion').set(owner.auth).send({ password: PASSWORD }).expect(200);
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '15 days' WHERE id = $1`, [owner.id]);

      expect(await app.get(AccountsService).anonymizeDueAccounts()).toBe(1);
      const { rows } = await pool.query(`SELECT m.status, p.avatar_media_id FROM media m JOIN user_profiles p ON p.user_id = m.owner_user_id WHERE m.id = $1`, [media.id]);
      expect(rows[0]).toEqual({ status: 'deleted', avatar_media_id: null });
      expect(await disk.exists(key)).toBe(false);
    });
  });
});
