import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import {
  DOCUMENT_CONTENT_TYPES,
  IMAGE_CONTENT_TYPES,
  MAX_DOCUMENT_BYTES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_DURATION_MS,
  VIDEO_CONTENT_TYPES,
  type AvatarView,
  type InitiateUploadRequest,
  type InitiateUploadResponse,
  type MediaView,
} from '@hobbi/validation';
import { AppConfig } from '../../common/config/app-config.module.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { isUniqueViolation } from '../../database/errors.js';
import type { Principal } from '../auth/principal.js';
import { ClubAccess, hasPermission } from '../clubs/club-access.service.js';
import { HEAD_BYTES, imageDimensions, mp4DurationMs, neutralizeMp4Metadata, sniffContentType } from './inspect.js';
import { stripMetadata } from './strip-metadata.js';
import { BlocksService } from '../social/blocks.service.js';
import { MediaRepository, type MediaRow } from './media.repository.js';

type Duration = `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`;
/** Who is looking: only the id matters for media access. */
type Viewer = Pick<Principal, 'id'> | null;

/** Which content types each purpose accepts. Purposes are added here as their milestone lands. */
const PURPOSE_TYPES: Record<string, readonly string[]> = {
  avatar: IMAGE_CONTENT_TYPES,
  club_logo: IMAGE_CONTENT_TYPES,
  club_cover: IMAGE_CONTENT_TYPES,
  activity_cover: IMAGE_CONTENT_TYPES,
  verification_document: DOCUMENT_CONTENT_TYPES,
  // M9: the only purposes that take video.
  post: [...IMAGE_CONTENT_TYPES, ...VIDEO_CONTENT_TYPES],
  story: [...IMAGE_CONTENT_TYPES, ...VIDEO_CONTENT_TYPES],
};

/** What a club purpose needs from the uploader (ClubAccess). */
/** The club permission each club media purpose needs (owner-only for verification documents). */
export const CLUB_PURPOSE_NEED = {
  club_logo: 'club.profile',
  club_cover: 'club.profile',
  activity_cover: 'activities.manage',
  verification_document: 'owner',
  // Posting and stories as a club (BR-COM-1).
  post: 'community.moderate',
  story: 'community.moderate',
} as const;

/** Private purposes skip public moderation: approved after validation, owner (and admins) only (BR-MED-4). */
const PRIVATE_PURPOSES = new Set<MediaRow['purpose']>(['verification_document']);

const isImage = (type: string) => (IMAGE_CONTENT_TYPES as readonly string[]).includes(type);
const isVideo = (type: string) => (VIDEO_CONTENT_TYPES as readonly string[]).includes(type);

/** Statuses in which the owner may download their own media. */
const OWNER_VISIBLE = new Set<MediaRow['status']>(['pending_moderation', 'approved', 'rejected']);

/**
 * Who besides the owner may see approved media, by purpose. Deny by default: a purpose that is
 * not listed is owner-only until its milestone adds a rule (post media follows the post's
 * visibility in M9; verification documents stay owner-and-admin only, via the admin API, in M3).
 */
const PUBLIC_ONCE_APPROVED = new Set<MediaRow['purpose']>(['avatar', 'club_logo', 'club_cover', 'activity_cover']);

/** Club media that staff with `club.profile` may see before approval. */

/**
 * Clients only ever upload to a staging key. `complete` copies the object once to the final key,
 * which no presigned URL can write, and validates and strips it there. A presigned PUT cannot be
 * revoked, so re-uploading to the old URL after completion only touches the staging copy, which
 * is deleted (and swept if re-created).
 */
export const STAGING_PREFIX = 'uploads/';
export const stagingKeyFor = (storageKey: string) => storageKey.replace(/^media\//, STAGING_PREFIX);

const DURATION_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const durationMs = (value: string) => {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(value)!;
  return Number(match[1]) * DURATION_MS[match[2]!]!;
};

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly repo: MediaRepository,
    private readonly disk: StorageDisk,
    private readonly config: AppConfig,
    private readonly clubAccess: ClubAccess,
    private readonly blocks: BlocksService,
  ) {}

  /** BR-MED-1: checks purpose, type and size, then hands out a presigned PUT for one server-chosen key. */
  async initiateUpload(user: Principal, input: InitiateUploadRequest): Promise<InitiateUploadResponse> {
    const ownerUserId = user.id;
    if (input.clubId) {
      // Club purposes: the uploader must be staff with the right role (404 / 403 from ClubAccess).
      await this.clubAccess.require(user, input.clubId, CLUB_PURPOSE_NEED[input.purpose as keyof typeof CLUB_PURPOSE_NEED]);
    }
    const allowed = PURPOSE_TYPES[input.purpose] ?? [];
    if (!allowed.includes(input.contentType)) {
      throw ProblemException.businessRule(
        'MEDIA_TYPE_NOT_ALLOWED',
        'Type not allowed for this purpose',
        `Allowed for ${input.purpose}: ${allowed.join(', ')}.`,
      );
    }
    const isDocument = input.purpose === 'verification_document';
    const limit = isDocument ? MAX_DOCUMENT_BYTES : isVideo(input.contentType) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (input.sizeBytes > limit) {
      throw ProblemException.businessRule('MEDIA_TOO_LARGE', 'File too large', `The limit is ${limit} bytes.`);
    }

    const id = randomUUID();
    const ttl = this.config.env.MEDIA_UPLOAD_URL_TTL as Duration;
    const row = await this.repo.insert({
      id,
      ownerUserId,
      ownerClubId: input.clubId ?? null,
      purpose: input.purpose,
      kind: input.contentType === 'application/pdf' ? 'document' : isVideo(input.contentType) ? 'video' : 'image',
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      // Server-generated, no client file name: nothing user-controlled ends up in the key.
      storageKey: `media/${ownerUserId}/${id}`,
      uploadExpiresAt: new Date(Date.now() + durationMs(ttl)),
    });
    const upload = await this.disk.signedUpload(stagingKeyFor(row.storageKey), {
      contentType: input.contentType,
      contentLength: input.sizeBytes,
      expiresIn: ttl,
    });
    return {
      media: await this.view(row, user),
      upload: { method: 'PUT', url: upload.url, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() },
    };
  }

  /**
   * BR-MED-2: verifies the stored object (exists, exact size, magic bytes match the declared type,
   * dimensions or duration within limits). On any mismatch the object is deleted and the media
   * fails; otherwise it enters moderation (BR-MED-3).
   *
   * Exactly one request validates an upload: it claims the row (`awaiting_upload` → `uploaded`)
   * first. Concurrent calls (a double tap, a retry after a timeout) get the current view, with
   * status `uploaded` while validation is in progress. Idempotent once validated.
   */
  async completeUpload(user: Principal, mediaId: string): Promise<MediaView> {
    const row = await this.managedMedia(user, mediaId);
    if (row.status === 'failed') {
      throw ProblemException.conflict('MEDIA_INVALID_STATE', 'Upload failed validation', row.failureReason ?? undefined);
    }
    if (row.status !== 'awaiting_upload' || !(await this.repo.claimForValidation(row.id))) {
      const current = (await this.repo.findById(row.id))!;
      if (current.status === 'failed') {
        throw ProblemException.conflict('MEDIA_INVALID_STATE', 'Upload failed validation', current.failureReason ?? undefined);
      }
      return this.view(current, user);
    }

    try {
      // This request owns the validation: copy from staging to the final key, which no URL can write.
      const staging = stagingKeyFor(row.storageKey);
      if (await this.disk.exists(staging)) {
        await this.disk.copy(staging, row.storageKey);
      } else if (!(await this.disk.exists(row.storageKey))) {
        await this.repo.releaseClaim(row.id);
        throw ProblemException.businessRule('UPLOAD_NOT_FOUND', 'Nothing uploaded yet', 'Upload the file to the presigned URL first.');
      }
      await this.deleteObjects([staging]);

      const measured = await this.inspect(row);
      if (typeof measured === 'string') {
        const key = await this.repo.markFailed(row.id, measured);
        if (key) await this.deleteObjects([key, stagingKeyFor(key)]);
        throw ProblemException.businessRule('MEDIA_VALIDATION_FAILED', 'File rejected', measured);
      }
      const validated = await this.repo.markValidated(row.id, measured, !PRIVATE_PURPOSES.has(row.purpose));
      return this.view(validated ?? (await this.repo.findById(row.id))!, user);
    } catch (error) {
      // Expected outcomes are already recorded; anything else gives the claim back for a retry.
      if (!(error instanceof ProblemException)) await this.repo.releaseClaim(row.id);
      throw error;
    }
  }

  /**
   * BR-MED-3/4/5: who may see the media; everything else answers 404.
   */
  async get(viewer: Viewer, mediaId: string): Promise<MediaView> {
    const row = await this.repo.findById(mediaId);
    if (!row || !(await this.access(row, viewer)).visible) throw ProblemException.notFound();
    return this.view(row, viewer);
  }

  /**
   * The single access rule for media (deny by default). `manage` means may complete, appeal and
   * delete it, and see its failure reason and appeal.
   * - Personal media (avatars): the uploader.
   * - Club media: the club role the purpose needs, read fresh (`club.profile` for logo and cover,
   *   the owner for verification documents). Who uploaded it does not matter, so a removed
   *   manager loses access to what they uploaded.
   * - Anyone sees approved media of a public purpose (avatars, club logos and covers).
   * Admins use the admin API, not this.
   */
  /**
   * Whether `viewer` may report this media (BR-SAF-2): it exists and they could see it, blocks
   * aside (a blocked user's avatar must stay reportable).
   */
  async reportable(mediaId: string, viewer: Pick<Principal, 'id'>): Promise<boolean> {
    const row = await this.repo.findById(mediaId);
    if (!row || row.status === 'deleted') return false;
    return (await this.access(row, viewer, { ignoreBlocks: true })).visible;
  }

  private async access(
    row: MediaRow,
    viewer: Viewer,
    options: { ignoreBlocks?: boolean } = {},
  ): Promise<{ visible: boolean; download: boolean; manage: boolean }> {
    const none = { visible: false, download: false, manage: false };
    if (row.status === 'deleted') return none;
    let manage = false;
    if (viewer && row.ownerClubId) {
      const staff = await this.clubAccess.membership(row.ownerClubId, viewer.id);
      const need = CLUB_PURPOSE_NEED[row.purpose as keyof typeof CLUB_PURPOSE_NEED];
      manage = need === 'owner' ? staff?.role === 'owner' : need !== undefined && hasPermission(staff, need);
    } else if (viewer && !row.ownerClubId) {
      manage = row.ownerUserId === viewer.id;
    }
    if (manage) return { visible: true, download: OWNER_VISIBLE.has(row.status), manage: true };
    // BR-SAF-1: between two users who block each other, avatars do not exist. Anonymous
    // requests still see approved avatars, which are public by design (DECISIONS, M7 notes).
    if (row.purpose === 'avatar' && viewer && !options.ignoreBlocks && (await this.blocks.blockedEitherWay(viewer.id, row.ownerUserId))) return none;
    if (row.status === 'approved' && (row.purpose === 'post' || row.purpose === 'story')) {
      // Never public by itself: only while a post or story that uses it is visible to this viewer.
      return (await this.repo.visibleThroughContent(row.id, viewer?.id ?? null)) ? { visible: true, download: true, manage: false } : none;
    }
    if (row.status === 'approved' && PUBLIC_ONCE_APPROVED.has(row.purpose)) {
      // A suspended owner's media is hidden from everyone but its managers (BR-ACC-7, BR-CLB-9).
      if (await this.repo.ownerIsSuspended(row.id)) return none;
      return { visible: true, download: true, manage: false };
    }
    return none;
  }

  async delete(user: Principal, mediaId: string): Promise<void> {
    const row = await this.managedMedia(user, mediaId);
    if (row.purpose === 'verification_document' && (await this.repo.inOpenVerification(row.id))) {
      throw ProblemException.conflict('MEDIA_INVALID_STATE', 'Document under review', 'It is part of an open verification request.');
    }
    const key = await this.repo.markDeleted(row.id);
    if (!key) throw ProblemException.notFound();
    await this.deleteObjects([key, stagingKeyFor(key)]);
  }

  /** BR-MED-6: one appeal per rejected media, which returns it to the moderation queue. */
  async createAppeal(user: Principal, mediaId: string, statement: string): Promise<MediaView> {
    const row = await this.managedMedia(user, mediaId);
    if (row.status !== 'rejected') {
      throw ProblemException.conflict('APPEAL_NOT_ALLOWED', 'Only rejected media can be appealed');
    }
    const opened = await this.repo
      .transaction((tx) => this.repo.openAppeal(mediaId, statement, tx))
      .catch((error: unknown) => {
        // The one-appeal-per-media unique index: an appeal was already decided.
        if (isUniqueViolation(error, 'moderation_cases_one_appeal_uq')) return false;
        throw error;
      });
    if (!opened) throw ProblemException.conflict('APPEAL_NOT_ALLOWED', 'This media was already appealed', 'Appeal decisions are final.');
    return this.view((await this.repo.findById(mediaId))!, user);
  }

  /** For `PATCH /v1/me`: the owner's own image with purpose `avatar`, not failed or deleted. */
  async assertUsableAvatar(ownerUserId: string, mediaId: string): Promise<void> {
    const row = await this.repo.findById(mediaId);
    const usable =
      row !== null &&
      row.ownerUserId === ownerUserId &&
      row.purpose === 'avatar' &&
      (row.status === 'pending_moderation' || row.status === 'approved');
    if (!usable) {
      throw ProblemException.businessRule(
        'INVALID_AVATAR',
        'Not a usable avatar',
        'Use an image you uploaded with purpose "avatar" that passed validation.',
      );
    }
  }

  /** For club and activity images: the club's own validated media of the matching purpose. */
  async assertUsableClubImage(clubId: string, mediaId: string, purpose: 'club_logo' | 'club_cover' | 'activity_cover'): Promise<void> {
    const row = await this.repo.findById(mediaId);
    const usable =
      row !== null &&
      row.ownerClubId === clubId &&
      row.purpose === purpose &&
      (row.status === 'pending_moderation' || row.status === 'approved');
    if (!usable) {
      throw ProblemException.businessRule(
        purpose === 'activity_cover' ? 'INVALID_ACTIVITY_MEDIA' : 'INVALID_CLUB_MEDIA',
        'Not a usable club image',
        `Use an image uploaded for this club with purpose "${purpose}" that passed validation.`,
      );
    }
  }

  /** Club logo/cover as shown to `viewer`: approved for everyone, any live state for staff with `club.profile`. */
  async clubImage(mediaId: string | null, viewer: Viewer): Promise<{ mediaId: string; status: 'pending_moderation' | 'approved' | 'rejected'; url: string | null; urlExpiresAt: string | null } | null> {
    if (!mediaId) return null;
    const row = await this.repo.findById(mediaId);
    if (!row || (row.status !== 'pending_moderation' && row.status !== 'approved' && row.status !== 'rejected')) return null;
    const access = await this.access(row, viewer);
    if (!access.visible) return null;
    const link = access.download ? await this.downloadLink(row) : null;
    return { mediaId: row.id, status: row.status, url: link?.url ?? null, urlExpiresAt: link?.expiresAt ?? null };
  }

  /**
   * Approved public images for listings, in one query: what anonymous visitors may see. Missing
   * or not-yet-approved ids are simply absent from the map.
   */
  async publicImages(ids: readonly (string | null)[]): Promise<Map<string, { mediaId: string; status: 'approved'; url: string; urlExpiresAt: string }>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    const result = new Map<string, { mediaId: string; status: 'approved'; url: string; urlExpiresAt: string }>();
    if (wanted.length === 0) return result;
    for (const row of await this.repo.findApproved(wanted)) {
      if (!PUBLIC_ONCE_APPROVED.has(row.purpose)) continue;
      const link = await this.downloadLink(row);
      result.set(row.id, { mediaId: row.id, status: 'approved', url: link.url, urlExpiresAt: link.expiresAt });
    }
    return result;
  }

  /** The owner's view of their avatar, in any moderation state. */
  async avatarFor(ownerUserId: string, mediaId: string | null): Promise<AvatarView | null> {
    if (!mediaId) return null;
    const row = await this.repo.findById(mediaId);
    if (!row || row.ownerUserId !== ownerUserId) return null;
    if (row.status !== 'pending_moderation' && row.status !== 'approved' && row.status !== 'rejected') return null;
    const link = await this.downloadLink(row);
    return { mediaId: row.id, status: row.status, url: link.url, urlExpiresAt: link.expiresAt };
  }

  /** A presigned GET for reviewers and owners. Callers must already have checked access. */
  async downloadLink(row: Pick<MediaRow, 'storageKey'>): Promise<{ url: string; expiresAt: string }> {
    const ttl = this.config.env.MEDIA_DOWNLOAD_URL_TTL as Duration;
    const url = await this.disk.signedUrl(row.storageKey, { expiresIn: ttl, disposition: 'inline' });
    return { url, expiresAt: new Date(Date.now() + durationMs(ttl)).toISOString() };
  }

  /** Best-effort object deletion after the database has moved on; leftovers are logged, never fatal. */
  async deleteObjects(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.disk.delete(keys);
    } catch (error) {
      this.logger.warn({ msg: 'object deletion failed', count: keys.length, error: (error as Error).message });
    }
  }

  /** Media the caller may manage; 404 when they cannot even see it, 403 when they can only see it. */
  private async managedMedia(user: Principal, mediaId: string): Promise<MediaRow> {
    const row = await this.repo.findById(mediaId);
    if (!row) throw ProblemException.notFound();
    const access = await this.access(row, user);
    if (!access.visible) throw ProblemException.notFound();
    if (!access.manage) throw ProblemException.forbidden('You cannot change this media.');
    return row;
  }

  private async view(row: MediaRow, viewer: Viewer): Promise<MediaView> {
    const access = await this.access(row, viewer);
    const isOwner = access.manage;
    const link = access.download ? await this.downloadLink(row) : null;
    const appeal = isOwner ? (await this.repo.appealStatuses([row.id])).get(row.id) : undefined;
    return {
      id: row.id,
      purpose: row.purpose,
      kind: row.kind,
      contentType: row.contentType,
      sizeBytes: row.sizeBytes,
      width: row.width,
      height: row.height,
      durationMs: row.durationMs,
      status: row.status,
      failureReason: isOwner ? row.failureReason : null,
      appealStatus: (appeal as MediaView['appealStatus']) ?? null,
      url: link?.url ?? null,
      urlExpiresAt: link?.expiresAt ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Returns measured metadata, or the reason the upload is rejected. */
  private async inspect(
    row: MediaRow,
  ): Promise<{ width: number | null; height: number | null; durationMs: number | null; sizeBytes: number } | string> {
    // Everything below reads the final key only, which no client can write.
    const stat = await this.disk.stat(row.storageKey);
    if (stat.size !== row.sizeBytes) return 'The uploaded size does not match the declared size.';

    if (row.contentType === 'application/pdf') {
      // Verification documents: private to the club owner and admins, so PDF metadata is kept.
      const head = await this.readRange(row.storageKey, 0, Math.min(row.sizeBytes, 1024) - 1);
      if (sniffContentType(head) !== 'application/pdf') return 'The file content does not match the declared type.';
      return { width: null, height: null, durationMs: null, sizeBytes: row.sizeBytes };
    }

    if (isImage(row.contentType)) {
      // Images are at most 10 MB: read once, then validate, strip and store from this one buffer.
      const original = await this.disk.getBuffer(row.storageKey);
      if (original.length !== row.sizeBytes) return 'The uploaded size does not match the declared size.';
      const detected = sniffContentType(original);
      if (detected !== row.contentType) return 'The file content does not match the declared type.';
      const dims = imageDimensions(original.subarray(0, HEAD_BYTES), detected);
      if (!dims) return 'The image header could not be read.';
      if (dims.width > MAX_IMAGE_DIMENSION || dims.height > MAX_IMAGE_DIMENSION) {
        return `Images may be at most ${MAX_IMAGE_DIMENSION}×${MAX_IMAGE_DIMENSION} pixels.`;
      }
      // Q-23: remove location and other metadata (keeping orientation) before anyone can see it.
      const stripped = stripMetadata(detected, original);
      if (!stripped.ok) return 'The image structure could not be processed.';
      if (stripped.changed) {
        await this.disk.put(row.storageKey, stripped.bytes, { contentType: row.contentType });
      }
      return { width: dims.width, height: dims.height, durationMs: null, sizeBytes: stripped.bytes.length };
    }
    const head = await this.readRange(row.storageKey, 0, Math.min(row.sizeBytes, HEAD_BYTES) - 1);
    if (sniffContentType(head) !== row.contentType) return 'The file content does not match the declared type.';
    const duration = await mp4DurationMs((start, end) => this.readRange(row.storageKey, start, end), row.sizeBytes);
    if (duration === null) return 'The video duration could not be read.';
    if (duration > MAX_VIDEO_DURATION_MS) return `Videos may be at most ${MAX_VIDEO_DURATION_MS / 1000} seconds long.`;
    // Q-23 for video (M9): location and other metadata boxes become `free` boxes of the same size,
    // before anyone else can see the file. A file that cannot be walked is rejected (fail closed).
    const video = await this.disk.getBuffer(row.storageKey);
    if (video.length !== row.sizeBytes) return 'The uploaded size does not match the declared size.';
    const neutralized = neutralizeMp4Metadata(video);
    if (!neutralized.ok) return 'The video structure could not be processed.';
    if (neutralized.changed) await this.disk.put(row.storageKey, video, { contentType: row.contentType });
    return { width: null, height: null, durationMs: duration, sizeBytes: row.sizeBytes };
  }

  private async readRange(key: string, start: number, end: number): Promise<Buffer> {
    const download = await this.disk.get(key, { range: { start, end } });
    const chunks: Buffer[] = [];
    for await (const chunk of download.body) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
  }
}
