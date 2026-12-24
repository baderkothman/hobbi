import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { InMemoryMailTransport } from '@nestjs/mail';
import { StorageDisk } from '@nestjs/storage';
import {
  AdminReportPage,
  ClubReportPage,
  CommentPage,
  CommentView,
  InitiateUploadResponse,
  MembershipPage,
  ClubView,
  MembershipView,
  MediaView,
  NotificationPage,
  PostPage,
  PostView,
  ProblemDetails,
  ReportReceipt,
  StoryPage,
  StoryView,
} from '@hobbi/validation';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/database.module.js';
import { MailTransportHolder } from '../src/infrastructure/mail/mail.module.js';
import { AccountsService } from '../src/modules/accounts/accounts.service.js';
import { StoriesService } from '../src/modules/community/stories.service.js';
import { type Account, type Auth, bookingFixtures, PASSWORD } from './support/booking-fixtures.js';
import { clearOutbox } from './support/test-database.js';
import { createTestApp } from './support/test-app.js';

const problem = (res: request.Response) => ProblemDetails.parse(res.body);

/** A minimal MP4 with a QuickTime location atom, a location key and an XMP box (moov before mdat). */
function phoneVideo(location: string): Buffer {
  const box = (type: string, ...children: Buffer[]) => {
    const body = Buffer.concat(children);
    const header = Buffer.alloc(8);
    header.writeUInt32BE(8 + body.length, 0);
    header.write(type, 4, 'latin1');
    return Buffer.concat([header, body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(3000, 16);
  const ftyp = Buffer.concat([Buffer.from('isom', 'latin1'), Buffer.alloc(4), Buffer.from('isommp41', 'latin1')]);
  return Buffer.concat([
    box('ftyp', ftyp),
    box('moov', box('mvhd', mvhd), box('udta', box('©xyz', Buffer.from(location, 'latin1'))), box('meta', Buffer.from(`com.apple.quicktime.location.ISO6709${location}`, 'latin1'))),
    box('uuid', Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex'), Buffer.from(`<xmp>${location}</xmp>`, 'latin1')),
    box('mdat', Buffer.alloc(256, 9)),
  ]);
}

describe('Community (M9)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let pool: Pool;
  let mail: InMemoryMailTransport;
  const fx = bookingFixtures(() => ({ http, pool, mail }));
  const { signUp, makeClub, addManager } = fx;

  const createPost = (who: Account, body: Record<string, unknown>) => request(http).post('/v1/posts').set(who.auth).send(body);
  const makePost = async (who: Account, body: Record<string, unknown>) => PostView.parse((await createPost(who, body).expect(201)).body);
  const getPost = (auth: Auth | null, postId: string) => (auth ? request(http).get(`/v1/posts/${postId}`).set(auth) : request(http).get(`/v1/posts/${postId}`));
  const ids = (page: { data: { id: string }[] }) => page.data.map((p) => p.id);
  const clubPosts = async (auth: Auth | null, clubId: string, query: Record<string, string> = {}) =>
    PostPage.parse((await (auth ? request(http).get(`/v1/clubs/${clubId}/posts`).query(query).set(auth) : request(http).get(`/v1/clubs/${clubId}/posts`).query(query)).expect(200)).body);
  const follow = (who: Account, userId: string) => request(http).put(`/v1/users/${userId}/follow`).set(who.auth).expect(204);
  const followClub = (who: Account, clubId: string) => request(http).put(`/v1/clubs/${clubId}/follow`).set(who.auth).expect(200);
  const block = (who: Account, userId: string) => request(http).put(`/v1/users/${userId}/block`).set(who.auth).expect(204);
  const join = (who: Account, clubId: string) => request(http).post(`/v1/clubs/${clubId}/membership-requests`).set(who.auth);
  const setMode = (clubId: string, mode: 'open' | 'approval') => pool.query('UPDATE club_settings SET membership_mode = $1 WHERE club_id = $2', [mode, clubId]);
  const notifications = async (who: Account) =>
    NotificationPage.parse((await request(http).get('/v1/notifications').query({ limit: '100' }).set(who.auth).expect(200)).body).data;
  /** An approved post or story image, inserted directly (M2 covers uploads and moderation). */
  const approvedMedia = async (owner: Account, purpose: 'post' | 'story', clubId: string | null = null, status = 'approved') => {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO media (owner_user_id, owner_club_id, purpose, kind, content_type, size_bytes, storage_key, status, upload_expires_at)
       VALUES ($1, $2, $3, 'image', 'image/jpeg', 100, $4, $5, now()) RETURNING id`,
      [owner.id, clubId, purpose, `media/test/${randomUUID()}.jpg`, status],
    );
    return rows[0]!.id;
  };
  const mediaStatus = (auth: Auth | null, mediaId: string) =>
    (auth ? request(http).get(`/v1/media/${mediaId}`).set(auth) : request(http).get(`/v1/media/${mediaId}`)).then((r) => r.status);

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

  describe('the visibility matrix (BR-COM-2, BR-SAF-1, BR-ACC-7)', () => {
    it('shows each post exactly to the right viewers, in every place it can appear', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      await setMode(club.clubId, 'open');
      const [author, follower, member, stranger, blockedByAuthor, blocksAuthor] = await Promise.all(
        ['Author', 'Follower', 'Member', 'Stranger', 'Blocked', 'Blocker'].map((name) => signUp('explorer', name)),
      );
      await follow(follower, author.id);
      for (const who of [author, member]) await join(who, club.clubId).expect(201);
      const blockedModerator = await signUp('club', 'Blocked moderator');
      await addManager(owner, club.clubId, blockedModerator, ['community.moderate']);
      await block(author, blockedModerator.id);
      await block(author, blockedByAuthor.id);
      await block(blocksAuthor, author.id);

      const post = async (visibility: string, community: boolean) => {
        const mediaId = await approvedMedia(author, 'post');
        const created = await makePost(author, { body: `${visibility} post`, visibility, mediaIds: [mediaId], ...(community ? { communityClubId: club.clubId } : {}) });
        return { id: created.id, mediaId };
      };
      const posts = {
        public: await post('public', true),
        followers: await post('followers', true),
        members: await post('members', true),
        hidden: await post('public', true),
      };
      await request(http).post(`/v1/posts/${posts.hidden.id}/hide`).set(owner.auth).expect(200);

      type Viewer = { name: string; auth: Auth | null; account?: Account };
      const viewers: Viewer[] = [
        { name: 'anonymous', auth: null },
        { name: 'author', auth: author.auth, account: author },
        { name: 'follower', auth: follower.auth, account: follower },
        { name: 'member', auth: member.auth, account: member },
        { name: 'stranger', auth: stranger.auth, account: stranger },
        { name: 'staff', auth: owner.auth, account: owner },
        { name: 'blockedByAuthor', auth: blockedByAuthor.auth, account: blockedByAuthor },
        { name: 'blocksAuthor', auth: blocksAuthor.auth, account: blocksAuthor },
        { name: 'blockedModerator', auth: blockedModerator.auth, account: blockedModerator },
      ];
      const expected: Record<keyof typeof posts, string[]> = {
        // Q-45: the community's moderators see everything in it, blocked or not, followers-only or not.
        public: ['anonymous', 'author', 'follower', 'member', 'stranger', 'staff', 'blockedModerator'],
        followers: ['author', 'follower', 'staff', 'blockedModerator'],
        members: ['author', 'member', 'staff', 'blockedModerator'],
        hidden: ['author', 'staff', 'blockedModerator'],
      };

      const check = async (expectations: Record<keyof typeof posts, string[]>) => {
        for (const viewer of viewers) {
          const listed = new Set(ids(await clubPosts(viewer.auth, club.clubId, { limit: '50' })));
          const person =
            viewer.auth && !['blockedByAuthor', 'blocksAuthor', 'staff', 'blockedModerator'].includes(viewer.name)
              ? new Set(ids(PostPage.parse((await request(http).get(`/v1/users/${author.id}/posts`).set(viewer.auth).expect(200)).body)))
              : null;
          for (const [kind, target] of Object.entries(posts) as [keyof typeof posts, { id: string; mediaId: string }][]) {
            const visible = expectations[kind].includes(viewer.name);
            const label = `${viewer.name} / ${kind}`;
            expect((await getPost(viewer.auth, target.id)).status, label).toBe(visible ? 200 : 404);
            expect(listed.has(target.id), `${label} in club list`).toBe(visible);
            if (person) expect(person.has(target.id), `${label} in person list`).toBe(visible);
            const comments = await (viewer.auth ? request(http).get(`/v1/posts/${target.id}/comments`).set(viewer.auth) : request(http).get(`/v1/posts/${target.id}/comments`));
            expect(comments.status, `${label} comments`).toBe(visible ? 200 : 404);
            const media = await mediaStatus(viewer.auth, target.mediaId);
            // The uploader manages their own media whatever the post's visibility.
            expect(media, `${label} media`).toBe(visible || viewer.name === 'author' ? 200 : 404);
          }
        }
      };
      await check(expected);

      // A suspended author's posts vanish for everyone else (BR-ACC-7), and come back.
      await pool.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [author.id]);
      for (const viewer of viewers.filter((v) => v.name !== 'author' && v.name !== 'staff' && v.name !== 'blockedModerator')) {
        for (const target of Object.values(posts)) expect((await getPost(viewer.auth, target.id)).status, `${viewer.name} while suspended`).toBe(404);
      }
      await pool.query(`UPDATE users SET status = 'active' WHERE id = $1`, [author.id]);
      await check(expected);
    });
  });

  describe('posts (BR-COM-1, BR-COM-3, BR-COM-4)', () => {
    it('enforces who may post where, as whom, with which media', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const [ann, outsider] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Out')];
      expect(problem(await createPost(owner, { body: 'hi', visibility: 'public' }).expect(403)).code).toBe('POST_NOT_ALLOWED');
      expect(problem(await createPost(outsider, { body: 'hi', visibility: 'public', communityClubId: club.clubId }).expect(403)).code).toBe('NOT_A_MEMBER');
      await createPost(ann, { body: 'hi', visibility: 'members' }).expect(400);
      await createPost(ann, { body: '   ', visibility: 'public' }).expect(400);
      await createPost(ann, { body: 'x'.repeat(5001), visibility: 'public' }).expect(400);

      const asClub = await makePost(owner, { body: 'Welcome!', visibility: 'public', actingClubId: club.clubId });
      expect(asClub).toMatchObject({ author: null, club: { id: club.clubId }, community: { id: club.clubId } });
      await createPost(ann, { body: 'x', visibility: 'public', actingClubId: club.clubId }).expect(403);

      const theirs = await approvedMedia(outsider, 'post');
      const avatar = await approvedMedia(ann, 'post');
      await pool.query(`UPDATE media SET purpose = 'avatar' WHERE id = $1`, [avatar]);
      for (const mediaId of [theirs, avatar, randomUUID()]) {
        expect(problem(await createPost(ann, { body: 'x', visibility: 'public', mediaIds: [mediaId] }).expect(422)).code).toBe('INVALID_POST_MEDIA');
      }
      const mine = await approvedMedia(ann, 'post');
      const pending = await approvedMedia(ann, 'post', null, 'pending_moderation');
      const withMedia = await makePost(ann, { body: 'pics', visibility: 'public', mediaIds: [mine, pending] });
      expect(withMedia.media.map((m) => m.status)).toEqual(['approved', 'pending_moderation']); // the author sees both
      expect(PostView.parse((await getPost(outsider.auth, withMedia.id).expect(200)).body).media.map((m) => m.mediaId)).toEqual([mine]);
      expect(problem(await createPost(ann, { body: 'again', visibility: 'public', mediaIds: [mine] }).expect(422)).code).toBe('INVALID_POST_MEDIA');

      // Two posts racing for the same media: one wins, the other gets 422, never a 500.
      const contested = await approvedMedia(ann, 'post');
      const raced = await Promise.all([1, 2].map(() => createPost(ann, { body: 'race', visibility: 'public', mediaIds: [contested] })));
      expect(raced.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 422]);

      // Q-34: blocking the manager who wrote a club post does not hide the club's post.
      const manager = await signUp('club', 'Manager');
      await addManager(owner, club.clubId, manager, ['community.moderate']);
      const clubPost = await makePost(manager, { body: 'From the club', visibility: 'public', actingClubId: club.clubId });
      await block(outsider, manager.id);
      await getPost(outsider.auth, clubPost.id).expect(200);
    });

    it('edits by the author only; deletes by the author or moderators, with the media', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      await setMode(club.clubId, 'open');
      const [ann, bob] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob')];
      await join(ann, club.clubId).expect(201);
      const mediaId = await approvedMedia(ann, 'post');
      const post = await makePost(ann, { body: 'v1', visibility: 'public', communityClubId: club.clubId, mediaIds: [mediaId] });
      await request(http).patch(`/v1/posts/${post.id}`).set(bob.auth).send({ body: 'hacked' }).expect(403);
      await request(http).patch(`/v1/posts/${post.id}`).set(owner.auth).send({ body: 'staff edit' }).expect(403);
      const edited = PostView.parse((await request(http).patch(`/v1/posts/${post.id}`).set(ann.auth).send({ body: 'v2', visibility: 'members' }).expect(200)).body);
      expect(edited).toMatchObject({ body: 'v2', visibility: 'members', editedAt: expect.any(String) });
      await request(http).delete(`/v1/posts/${post.id}`).set(bob.auth).expect(404); // members-only: Bob cannot see it
      await request(http).delete(`/v1/posts/${post.id}`).set(owner.auth).expect(204);
      await getPost(ann.auth, post.id).expect(404);
      expect((await pool.query('SELECT status FROM media WHERE id = $1', [mediaId])).rows[0]).toEqual({ status: 'deleted' });
    });

    it('likes and comments follow the post and the people (BR-COM-7)', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const [ann, bob, cid, troll] = await Promise.all(['Ann', 'Bob', 'Cid', 'Troll'].map((n) => signUp('explorer', n)));
      const post = await makePost(ann, { body: 'hello', visibility: 'public' });
      await request(http).put(`/v1/posts/${post.id}/like`).set(bob.auth).expect(204);
      await request(http).put(`/v1/posts/${post.id}/like`).set(bob.auth).expect(204);
      await request(http).put(`/v1/posts/${post.id}/like`).set(owner.auth).expect(403); // explorers like
      expect(PostView.parse((await getPost(bob.auth, post.id).expect(200)).body)).toMatchObject({ likeCount: 1, viewer: { liked: true } });
      await request(http).delete(`/v1/posts/${post.id}/like`).set(bob.auth).expect(204);
      await request(http).delete(`/v1/posts/${post.id}/like`).set(bob.auth).expect(204);

      const comment = (who: Account, body: Record<string, unknown>) => request(http).post(`/v1/posts/${post.id}/comments`).set(who.auth).send(body);
      const byBob = CommentView.parse((await comment(bob, { body: 'nice' }).expect(201)).body);
      const byCid = CommentView.parse((await comment(cid, { body: 'agreed' }).expect(201)).body);
      const asClub = CommentView.parse((await comment(owner, { body: 'from the club', actingClubId: club.clubId }).expect(201)).body);
      expect(asClub).toMatchObject({ author: null, club: { id: club.clubId } });
      await comment(owner, { body: 'as me' }).expect(403);
      await block(ann, troll.id);
      await comment(troll, { body: 'troll' }).expect(404);
      await block(bob, cid.id);
      const bobSees = CommentPage.parse((await request(http).get(`/v1/posts/${post.id}/comments`).set(bob.auth).expect(200)).body);
      expect(ids(bobSees)).toEqual([byBob.id, asClub.id]); // Cid is hidden from Bob, and the other way round
      const anonymous = CommentPage.parse((await request(http).get(`/v1/posts/${post.id}/comments`).expect(200)).body);
      expect(ids(anonymous)).toEqual([byBob.id, byCid.id, asClub.id]);

      await request(http).delete(`/v1/comments/${byCid.id}`).set(owner.auth).expect(403); // not this post's community
      await request(http).delete(`/v1/comments/${byCid.id}`).set(ann.auth).expect(204); // the post's author
      await request(http).delete(`/v1/comments/${byBob.id}`).set(bob.auth).expect(204); // its own author
      expect(PostView.parse((await getPost(null, post.id).expect(200)).body).commentCount).toBe(1);
    });

    it('moderators pin (at most 3, first page first) and hide posts, audit-logged', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const [mod, noPerm] = [await signUp('club', 'Mod'), await signUp('club', 'NoPerm')];
      await addManager(owner, club.clubId, mod, ['community.moderate']);
      await addManager(owner, club.clubId, noPerm, ['bookings.manage']);
      const made: PostView[] = [];
      for (let i = 0; i < 5; i++) made.push(await makePost(owner, { body: `p${i}`, visibility: 'public', actingClubId: club.clubId }));
      await request(http).post(`/v1/posts/${made[0]!.id}/pin`).set(noPerm.auth).expect(403);
      for (const p of made.slice(0, 3)) await request(http).post(`/v1/posts/${p.id}/pin`).set(mod.auth).expect(200);
      await request(http).post(`/v1/posts/${made[0]!.id}/pin`).set(mod.auth).expect(200); // idempotent
      expect(problem(await request(http).post(`/v1/posts/${made[3]!.id}/pin`).set(mod.auth).expect(409)).code).toBe('PIN_LIMIT_REACHED');
      const first = await clubPosts(null, club.clubId, { limit: '1' });
      expect(first.data.slice(0, 3).every((p) => p.pinned)).toBe(true);
      expect(first.data).toHaveLength(4); // 3 pinned + 1 unpinned
      const rest = await clubPosts(null, club.clubId, { limit: '5', cursor: first.page.nextCursor! });
      expect(rest.data.every((p) => !p.pinned)).toBe(true);
      expect(new Set([...ids(first), ...ids(rest)]).size).toBe(5);

      const hidden = PostView.parse((await request(http).post(`/v1/posts/${made[0]!.id}/hide`).set(mod.auth).expect(200)).body);
      expect(hidden).toMatchObject({ status: 'hidden', pinned: false });
      await getPost(null, made[0]!.id).expect(404);
      expect((await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'community.post.hidden' AND target_id = $1`, [made[0]!.id])).rows[0]).toEqual({ n: 1 });
      await request(http).post(`/v1/posts/${made[0]!.id}/unhide`).set(mod.auth).expect(200);
      await getPost(null, made[0]!.id).expect(200);
    });

    it('the feed has followed people, unmuted followed clubs and own communities only (BR-SOC-2)', async () => {
      const [ownerA, ownerB] = [await signUp('club', 'A'), await signUp('club', 'B')];
      const [clubA, clubB] = [await makeClub(ownerA), await makeClub(ownerB)];
      const [me, friend, stranger] = [await signUp('explorer', 'Me'), await signUp('explorer', 'Friend'), await signUp('explorer', 'Stranger')];
      await follow(me, friend.id);
      await followClub(me, clubA.clubId);
      await followClub(me, clubB.clubId);
      const mine = await makePost(me, { body: 'mine', visibility: 'public' });
      const friends = await makePost(friend, { body: 'friend', visibility: 'followers' });
      const strangers = await makePost(stranger, { body: 'stranger', visibility: 'public' });
      const fromA = await makePost(ownerA, { body: 'A news', visibility: 'followers', actingClubId: clubA.clubId });
      const fromB = await makePost(ownerB, { body: 'B news', visibility: 'public', actingClubId: clubB.clubId });
      await request(http).patch(`/v1/clubs/${clubB.clubId}/follow`).set(me.auth).send({ muted: true }).expect(200);
      const feed = ids(PostPage.parse((await request(http).get('/v1/feed').set(me.auth).expect(200)).body));
      expect(feed).toEqual([fromA.id, friends.id, mine.id]);
      expect(feed).not.toContain(strangers.id);
      expect(feed).not.toContain(fromB.id);
      const clubFeed = ids(PostPage.parse((await request(http).get('/v1/feed').set(ownerA.auth).expect(200)).body));
      expect(clubFeed).toEqual([fromA.id]);
    });
  });

  describe('stories (BR-COM-5, Q-43)', () => {
    it('reach followers once approved, expire after 24 hours and are purged with their media', async () => {
      const [ann, fan, other] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Fan'), await signUp('explorer', 'Other')];
      await follow(fan, ann.id);
      const mediaId = await approvedMedia(ann, 'story', null, 'pending_moderation');
      const story = StoryView.parse((await request(http).post('/v1/stories').set(ann.auth).send({ mediaId, caption: 'Top!' }).expect(201)).body);
      const feed = async (who: Account) => ids(StoryPage.parse((await request(http).get('/v1/stories').set(who.auth).expect(200)).body));
      expect(await feed(ann)).toEqual([story.id]);
      expect(await feed(fan)).toEqual([]); // media still in moderation
      await request(http).post('/v1/reports').set(fan.auth).send({ targetType: 'story', targetId: story.id, reason: 'spam' }).expect(404);
      await pool.query(`UPDATE media SET status = 'approved' WHERE id = $1`, [mediaId]);
      expect(await feed(fan)).toEqual([story.id]);
      expect(await feed(other)).toEqual([]);
      expect(await mediaStatus(fan.auth, mediaId)).toBe(200);
      expect(await mediaStatus(other.auth, mediaId)).toBe(404);
      await request(http).post('/v1/stories').set(ann.auth).send({ mediaId }).expect(422); // used already

      await pool.query(`UPDATE stories SET expires_at = now() - interval '1 second' WHERE id = $1`, [story.id]);
      expect(await feed(fan)).toEqual([]);
      expect(await mediaStatus(fan.auth, mediaId)).toBe(404);
      expect(await app.get(StoriesService).purgeExpired()).toBeGreaterThanOrEqual(1);
      expect((await pool.query('SELECT 1 FROM stories WHERE id = $1', [story.id])).rows).toEqual([]);
      expect((await pool.query('SELECT status FROM media WHERE id = $1', [mediaId])).rows[0]).toEqual({ status: 'deleted' });

      const second = StoryView.parse((await request(http).post('/v1/stories').set(ann.auth).send({ mediaId: await approvedMedia(ann, 'story') }).expect(201)).body);
      await request(http).delete(`/v1/stories/${second.id}`).set(fan.auth).expect(403);
      await request(http).delete(`/v1/stories/${second.id}`).set(ann.auth).expect(204);
    });

    it('strips location metadata from uploaded videos before anyone sees them (Q-23)', async () => {
      const ann = await signUp('explorer', 'Ann');
      const location = '+47.4979+019.0402/';
      const bytes = phoneVideo(location);
      const started = InitiateUploadResponse.parse(
        (await request(http).post('/v1/media/uploads').set(ann.auth).send({ purpose: 'story', contentType: 'video/mp4', sizeBytes: bytes.length }).expect(201)).body,
      );
      const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: new Uint8Array(bytes) });
      expect(put.status).toBe(200);
      const done = MediaView.parse((await request(http).post(`/v1/media/${started.media.id}/complete`).set(ann.auth).expect(200)).body);
      expect(done).toMatchObject({ status: 'pending_moderation', durationMs: 3000, sizeBytes: bytes.length });
      const key = (await pool.query<{ storage_key: string }>('SELECT storage_key FROM media WHERE id = $1', [done.id])).rows[0]!.storage_key;
      const stored = await app.get(StorageDisk).getBuffer(key);
      expect(stored.length).toBe(bytes.length);
      expect(stored.includes(Buffer.from(location, 'latin1'))).toBe(false);
      expect(stored.includes(Buffer.alloc(256, 9))).toBe(true);
    });
  });

  describe('memberships (BR-COM-6)', () => {
    it('open clubs accept at once; approval clubs queue, notify and decide', async () => {
      const owner = await signUp('club', 'Owner');
      const [openClub, closedClub] = [await makeClub(owner), await makeClub(owner)];
      await setMode(openClub.clubId, 'open');
      const [ann, bob, cid] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Bob'), await signUp('explorer', 'Cid')];
      expect(MembershipView.parse((await join(ann, openClub.clubId).expect(201)).body).status).toBe('active');
      expect(problem(await join(ann, openClub.clubId).expect(409)).code).toBe('MEMBERSHIP_EXISTS');
      await join(owner, openClub.clubId).expect(403);

      const pending = MembershipView.parse((await join(bob, closedClub.clubId).expect(201)).body);
      expect(pending.status).toBe('pending');
      expect((await notifications(owner)).some((n) => n.type === 'membership.requested' && n.data.membershipId === pending.id)).toBe(true);
      const queue = MembershipPage.parse((await request(http).get(`/v1/clubs/${closedClub.clubId}/membership-requests`).set(owner.auth).expect(200)).body);
      expect(queue.data.map((m) => m.id)).toEqual([pending.id]);
      await request(http).get(`/v1/clubs/${closedClub.clubId}/membership-requests`).set(bob.auth).expect(403);
      const approved = MembershipView.parse((await request(http).post(`/v1/membership-requests/${pending.id}/approve`).set(owner.auth).expect(200)).body);
      expect(approved).toMatchObject({ status: 'active', person: { id: bob.id } });
      expect((await notifications(bob)).some((n) => n.type === 'membership.approved')).toBe(true);
      expect(problem(await request(http).post(`/v1/membership-requests/${pending.id}/approve`).set(owner.auth).expect(409)).code).toBe('MEMBERSHIP_INVALID_STATE');

      const cids = MembershipView.parse((await join(cid, closedClub.clubId).expect(201)).body);
      await request(http).delete(`/v1/membership-requests/${cids.id}`).set(bob.auth).expect(404);
      await request(http).delete(`/v1/membership-requests/${cids.id}`).set(cid.auth).expect(204);
      const again = MembershipView.parse((await join(cid, closedClub.clubId).expect(201)).body);
      expect(MembershipView.parse((await request(http).post(`/v1/membership-requests/${again.id}/reject`).set(owner.auth).expect(200)).body).status).toBe('rejected');

      const members = MembershipPage.parse((await request(http).get(`/v1/clubs/${closedClub.clubId}/members`).set(bob.auth).expect(200)).body);
      expect(members.data.map((m) => m.person?.id)).toEqual([bob.id]);
      await request(http).get(`/v1/clubs/${closedClub.clubId}/members`).set(cid.auth).expect(403);
      await request(http).delete(`/v1/clubs/${openClub.clubId}/members/${ann.id}`).set(bob.auth).expect(403);
      await request(http).delete(`/v1/clubs/${openClub.clubId}/members/${ann.id}`).set(ann.auth).expect(204); // leaves
      await request(http).delete(`/v1/clubs/${closedClub.clubId}/members/${bob.id}`).set(owner.auth).expect(204); // removed
      await request(http).delete(`/v1/clubs/${closedClub.clubId}/members/${bob.id}`).set(owner.auth).expect(404);

      // Q-46: a removed member goes through approval again, even in an open club.
      await request(http).delete(`/v1/clubs/${openClub.clubId}/members/${ann.id}`).set(owner.auth).expect(404); // Ann already left
      expect(MembershipView.parse((await join(ann, openClub.clubId).expect(201)).body).status).toBe('active'); // leaving is not removal
      await request(http).delete(`/v1/clubs/${openClub.clubId}/members/${ann.id}`).set(owner.auth).expect(204);
      expect(MembershipView.parse((await join(ann, openClub.clubId).expect(201)).body).status).toBe('pending');
    });

    it('getClub tells an explorer their own follow and membership, and everyone the mode (G-07)', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      const ann = await signUp('explorer', 'Ann');
      const getClub = async (auth: Auth | null) =>
        ClubView.parse((await (auth ? request(http).get(`/v1/clubs/${club.clubId}`).set(auth) : request(http).get(`/v1/clubs/${club.clubId}`)).expect(200)).body);

      const anonymous = await getClub(null);
      expect(anonymous).toMatchObject({ membershipMode: 'approval', explorer: null });
      expect(await getClub(owner.auth)).toMatchObject({ membershipMode: 'approval', explorer: null, viewer: { role: 'owner' } });
      expect((await getClub(ann.auth)).explorer).toEqual({ following: false, muted: false, membership: null });

      await followClub(ann, club.clubId);
      await request(http).patch(`/v1/clubs/${club.clubId}/follow`).set(ann.auth).send({ muted: true }).expect(200);
      const pending = MembershipView.parse((await join(ann, club.clubId).expect(201)).body);
      expect((await getClub(ann.auth)).explorer).toEqual({ following: true, muted: true, membership: { id: pending.id, status: 'pending' } });

      // After a reload the request id is still available to withdraw it.
      await request(http).delete(`/v1/membership-requests/${(await getClub(ann.auth)).explorer!.membership!.id}`).set(ann.auth).expect(204);
      expect((await getClub(ann.auth)).explorer!.membership).toBeNull();
      await setMode(club.clubId, 'open');
      const active = MembershipView.parse((await join(ann, club.clubId).expect(201)).body);
      expect(await getClub(ann.auth)).toMatchObject({ membershipMode: 'open', explorer: { membership: { id: active.id, status: 'active' } } });
      // Club search results stay lean: no per-viewer fields.
      const search = (await request(http).get('/v1/clubs').query({ q: anonymous.name }).set(ann.auth).expect(200)).body as { data: Record<string, unknown>[] };
      for (const c of search.data) expect(c).not.toHaveProperty('explorer');
    });

    it('pages members without repeats when some are hidden from the viewer', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      await setMode(club.clubId, 'open');
      const people: Account[] = [];
      for (let i = 0; i < 6; i++) {
        const person = await signUp('explorer', `M${i}`);
        await join(person, club.clubId).expect(201);
        people.push(person);
      }
      const viewer = people[0]!;
      await block(viewer, people[3]!.id);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: MembershipPage = MembershipPage.parse(
          (await request(http).get(`/v1/clubs/${club.clubId}/members`).query({ limit: '2', ...(cursor ? { cursor } : {}) }).set(viewer.auth).expect(200)).body,
        );
        seen.push(...page.data.map((m) => m.person!.id));
        cursor = page.page.nextCursor;
      } while (cursor);
      expect(seen.length).toBe(new Set(seen).size);
      expect(new Set(seen)).toEqual(new Set(people.filter((_, i) => i !== 3).map((p) => p.id)));
    });
  });

  describe('community reports (BR-SAF-2..4, Q-40)', () => {
    it('route community posts to the club and the rest to admins; clubs hide, dismiss or escalate', async () => {
      const owner = await signUp('club', 'Owner');
      const club = await makeClub(owner);
      await setMode(club.clubId, 'open');
      const [ann, rep, rep2] = [await signUp('explorer', 'Ann'), await signUp('explorer', 'Rep'), await signUp('explorer', 'Rep2')];
      await join(ann, club.clubId).expect(201);
      const inCommunity = await makePost(ann, { body: 'spam!!', visibility: 'public', communityClubId: club.clubId });
      const personal = await makePost(ann, { body: 'personal', visibility: 'public' });
      const byClub = await makePost(owner, { body: 'club post', visibility: 'public', actingClubId: club.clubId });
      const report = async (who: Account, targetType: string, targetId: string) =>
        ReportReceipt.parse((await request(http).post('/v1/reports').set(who.auth).send({ targetType, targetId, reason: 'spam' }).expect(201)).body);
      const toClub = await report(rep, 'post', inCommunity.id);
      expect(toClub.status).toBe('open');
      await report(rep2, 'post', inCommunity.id);
      expect((await report(rep, 'post', personal.id)).status).toBe('escalated');
      expect((await report(rep, 'post', byClub.id)).status).toBe('escalated'); // a club never judges itself
      expect(problem(await request(http).post('/v1/reports').set(ann.auth).send({ targetType: 'post', targetId: personal.id, reason: 'spam' }).expect(422)).code).toBe('CANNOT_REPORT_SELF');

      const admin = await signUp('explorer', 'Admin');
      await pool.query(`UPDATE users SET account_type = 'admin' WHERE id = $1`, [admin.id]);
      const adminQueue = AdminReportPage.parse((await request(http).get('/v1/admin/reports').query({ limit: '100' }).set(admin.auth).expect(200)).body);
      expect(adminQueue.data.map((r) => r.id)).not.toContain(toClub.id);

      const clubQueue = ClubReportPage.parse((await request(http).get(`/v1/clubs/${club.clubId}/reports`).set(owner.auth).expect(200)).body);
      expect(clubQueue.data.map((r) => r.targetId)).toEqual([inCommunity.id, inCommunity.id]);
      expect(JSON.stringify(clubQueue)).not.toContain(rep.id); // never the reporter (BR-SAF-4)
      await request(http).get(`/v1/clubs/${club.clubId}/reports`).set(ann.auth).expect(403);

      const resolved = await request(http).post(`/v1/reports/${toClub.id}/resolve`).set(owner.auth).send({ action: 'hide', note: 'Advertising.' }).expect(200);
      expect(resolved.body.status).toBe('actioned');
      expect((await pool.query('SELECT status FROM posts WHERE id = $1', [inCommunity.id])).rows[0]).toEqual({ status: 'hidden' });
      expect((await pool.query(`SELECT count(*)::int AS n FROM reports WHERE target_id = $1 AND status = 'actioned'`, [inCommunity.id])).rows[0]).toEqual({ n: 2 });
      expect(problem(await request(http).post(`/v1/reports/${toClub.id}/resolve`).set(owner.auth).send({ action: 'dismiss' }).expect(409)).code).toBe('REPORT_NOT_OPEN');

      const comment = CommentView.parse((await request(http).post(`/v1/posts/${byClub.id}/comments`).set(ann.auth).send({ body: 'rude' }).expect(201)).body);
      const aboutComment = await report(rep, 'comment', comment.id);
      expect(aboutComment.status).toBe('open');
      const escalated = await request(http).post(`/v1/reports/${aboutComment.id}/escalate`).set(owner.auth).send({ note: 'Threat.' }).expect(200);
      expect(escalated.body.status).toBe('escalated');
      const after = AdminReportPage.parse((await request(http).get('/v1/admin/reports').query({ limit: '100' }).set(admin.auth).expect(200)).body);
      expect(after.data.map((r) => r.id)).toContain(aboutComment.id);
      await request(http).post(`/v1/reports/${aboutComment.id}/resolve`).set(owner.auth).send({ action: 'dismiss' }).expect(409);

      // The admins remove the comment for good.
      await request(http).post(`/v1/admin/reports/${aboutComment.id}/remove-content`).set(admin.auth).send({ reason: 'Threatening.' }).expect(200);
      expect((await pool.query('SELECT status FROM post_comments WHERE id = $1', [comment.id])).rows[0]).toEqual({ status: 'removed' });
      expect((await notifications(ann)).some((n) => n.type === 'content.removed' && n.data.commentId === comment.id)).toBe(true);
    });
  });

  it('anonymization deletes personal content and memberships, and keeps what was posted as a club (Q-41)', async () => {
    const owner = await signUp('club', 'Owner');
    const club = await makeClub(owner);
    await setMode(club.clubId, 'open');
    const manager = await signUp('club', 'Leaving manager');
    await addManager(owner, club.clubId, manager, ['community.moderate']);
    const leaver = await signUp('explorer', 'Leaver');
    await join(leaver, club.clubId).expect(201);
    const personal = await makePost(leaver, { body: 'mine', visibility: 'public', communityClubId: club.clubId });
    const clubPost = await makePost(manager, { body: 'club news', visibility: 'public', actingClubId: club.clubId });
    await request(http).post(`/v1/posts/${clubPost.id}/comments`).set(leaver.auth).send({ body: 'hi' }).expect(201);
    await request(http).put(`/v1/posts/${clubPost.id}/like`).set(leaver.auth).expect(204);
    for (const who of [leaver, manager]) {
      await request(http).post('/v1/me/deletion').set(who.auth).send({ password: PASSWORD }).expect(200);
      await pool.query(`UPDATE users SET deletion_requested_at = now() - interval '30 days' WHERE id = $1`, [who.id]);
    }
    await app.get(AccountsService).anonymizeDueAccounts();
    const { rows } = await pool.query(
      `SELECT (SELECT count(*)::int FROM posts WHERE id = $1) AS personal, (SELECT count(*)::int FROM posts WHERE id = $2) AS club_post,
              (SELECT count(*)::int FROM post_comments WHERE author_user_id = $3) AS comments, (SELECT count(*)::int FROM post_likes WHERE user_id = $3) AS likes,
              (SELECT count(*)::int FROM club_memberships WHERE user_id = $3) AS memberships`,
      [personal.id, clubPost.id, leaver.id],
    );
    expect(rows[0]).toEqual({ personal: 0, club_post: 1, comments: 0, likes: 0, memberships: 0 });
    await getPost(null, clubPost.id).expect(200);
  });
});
