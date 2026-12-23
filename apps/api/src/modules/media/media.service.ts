import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import {
  IMAGE_CONTENT_TYPES,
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
import { HEAD_BYTES, imageDimensions, mp4DurationMs, sniffContentType } from './inspect.js';
import { stripMetadata } from './strip-metadata.js';
import { MediaRepository, type MediaRow } from './media.repository.js';

type Duration = `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`;

/** Which content types each purpose accepts. Purposes are added here as their milestone lands. */
const PURPOSE_TYPES: Record<string, readonly string[]> = {
  avatar: IMAGE_CONTENT_TYPES,
};

const isImage = (type: string) => (IMAGE_CONTENT_TYPES as readonly string[]).includes(type);
const isVideo = (type: string) => (VIDEO_CONTENT_TYPES as readonly string[]).includes(type);

/** Statuses in which the owner may download their own media. */
const OWNER_VISIBLE = new Set<MediaRow['status']>(['pending_moderation', 'approved', 'rejected']);

/**
 * Who besides the owner may see approved media, by purpose. Deny by default: a purpose that is
 * not listed is owner-only until its milestone adds a rule (post media follows the post's
 * visibility in M9; verification documents stay owner-and-admin only, via the admin API, in M3).
 */
const PUBLIC_ONCE_APPROVED = new Set<MediaRow['purpose']>(['avatar']);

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
  ) {}

  /** BR-MED-1: checks purpose, type and size, then hands out a presigned PUT for one server-chosen key. */
  async initiateUpload(ownerUserId: string, input: InitiateUploadRequest): Promise<InitiateUploadResponse> {
    const allowed = PURPOSE_TYPES[input.purpose] ?? [];
    if (!allowed.includes(input.contentType)) {
      throw ProblemException.businessRule(
        'MEDIA_TYPE_NOT_ALLOWED',
        'Type not allowed for this purpose',
        `Allowed for ${input.purpose}: ${allowed.join(', ')}.`,
      );
    }
    const limit = isVideo(input.contentType) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (input.sizeBytes > limit) {
      throw ProblemException.businessRule('MEDIA_TOO_LARGE', 'File too large', `The limit is ${limit} bytes.`);
    }

    const id = randomUUID();
    const ttl = this.config.env.MEDIA_UPLOAD_URL_TTL as Duration;
    const row = await this.repo.insert({
      id,
      ownerUserId,
      purpose: input.purpose,
      kind: isVideo(input.contentType) ? 'video' : 'image',
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      // Server-generated, no client file name: nothing user-controlled ends up in the key.
      storageKey: `media/${ownerUserId}/${id}`,
      uploadExpiresAt: new Date(Date.now() + durationMs(ttl)),
    });
    const upload = await this.disk.signedUpload(row.storageKey, {
      contentType: input.contentType,
      contentLength: input.sizeBytes,
      expiresIn: ttl,
    });
    return {
      media: await this.view(row, ownerUserId),
      upload: { method: 'PUT', url: upload.url, headers: upload.headers, expiresAt: upload.expiresAt.toISOString() },
    };
  }

  /**
   * BR-MED-2: verifies the stored object (exists, exact size, magic bytes match the declared type,
   * dimensions or duration within limits). On any mismatch the object is deleted and the media
   * fails; otherwise it enters moderation (BR-MED-3). Idempotent once validated.
   */
  async completeUpload(ownerUserId: string, mediaId: string): Promise<MediaView> {
    const row = await this.ownMedia(ownerUserId, mediaId);
    if (row.status !== 'awaiting_upload') {
      if (row.status === 'failed') {
        throw ProblemException.conflict('MEDIA_INVALID_STATE', 'Upload failed validation', row.failureReason ?? undefined);
      }
      return this.view(row, ownerUserId);
    }
    if (!(await this.disk.exists(row.storageKey))) {
      throw ProblemException.businessRule('UPLOAD_NOT_FOUND', 'Nothing uploaded yet', 'Upload the file to the presigned URL first.');
    }

    const measured = await this.inspect(row);
    if (typeof measured === 'string') {
      const key = await this.repo.markFailed(row.id, measured);
      if (key) await this.deleteObjects([key]);
      throw ProblemException.businessRule('MEDIA_VALIDATION_FAILED', 'File rejected', measured);
    }
    const validated = await this.repo.markValidated(row.id, measured);
    return this.view(validated ?? (await this.repo.findById(row.id))!, ownerUserId);
  }

  /**
   * BR-MED-3/4/5: owners see their media in any live state; others only approved media whose
   * purpose is public (avatars today). Everything else answers 404.
   */
  async get(viewerUserId: string | null, mediaId: string): Promise<MediaView> {
    const row = await this.repo.findById(mediaId);
    if (!row || !this.canView(row, viewerUserId)) throw ProblemException.notFound();
    return this.view(row, viewerUserId);
  }

  private canView(row: MediaRow, viewerUserId: string | null): boolean {
    if (row.status === 'deleted') return false;
    if (row.ownerUserId === viewerUserId) return true;
    return row.status === 'approved' && PUBLIC_ONCE_APPROVED.has(row.purpose);
  }

  async delete(ownerUserId: string, mediaId: string): Promise<void> {
    const key = await this.repo.markDeleted(mediaId, ownerUserId);
    if (!key) throw ProblemException.notFound();
    await this.deleteObjects([key]);
  }

  /** BR-MED-6: one appeal per rejected media, which returns it to the moderation queue. */
  async createAppeal(ownerUserId: string, mediaId: string, statement: string): Promise<MediaView> {
    const row = await this.ownMedia(ownerUserId, mediaId);
    if (row.status !== 'rejected') {
      throw ProblemException.conflict('APPEAL_NOT_ALLOWED', 'Only rejected media can be appealed');
    }
    const opened = await this.repo
      .transaction((tx) => this.repo.openAppeal(mediaId, ownerUserId, statement, tx))
      .catch((error: unknown) => {
        // The one-appeal-per-media unique index: an appeal was already decided.
        if (isUniqueViolation(error, 'moderation_cases_one_appeal_uq')) return false;
        throw error;
      });
    if (!opened) throw ProblemException.conflict('APPEAL_NOT_ALLOWED', 'This media was already appealed', 'Appeal decisions are final.');
    return this.view((await this.repo.findById(mediaId))!, ownerUserId);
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

  private async ownMedia(ownerUserId: string, mediaId: string): Promise<MediaRow> {
    const row = await this.repo.findById(mediaId);
    if (!row || row.ownerUserId !== ownerUserId || row.status === 'deleted') throw ProblemException.notFound();
    return row;
  }

  private async view(row: MediaRow, viewerUserId: string | null): Promise<MediaView> {
    const isOwner = row.ownerUserId === viewerUserId;
    const downloadable = isOwner
      ? OWNER_VISIBLE.has(row.status)
      : row.status === 'approved' && PUBLIC_ONCE_APPROVED.has(row.purpose);
    const link = downloadable ? await this.downloadLink(row) : null;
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
    const stat = await this.disk.stat(row.storageKey);
    if (stat.size !== row.sizeBytes) return 'The uploaded size does not match the declared size.';
    const head = await this.readRange(row.storageKey, 0, Math.min(row.sizeBytes, HEAD_BYTES) - 1);
    const detected = sniffContentType(head);
    if (detected !== row.contentType) return 'The file content does not match the declared type.';

    if (isImage(detected)) {
      const dims = imageDimensions(head, detected);
      if (!dims) return 'The image header could not be read.';
      if (dims.width > MAX_IMAGE_DIMENSION || dims.height > MAX_IMAGE_DIMENSION) {
        return `Images may be at most ${MAX_IMAGE_DIMENSION}×${MAX_IMAGE_DIMENSION} pixels.`;
      }
      // Q-23: remove location and other metadata (keeping orientation) before anyone can see it.
      // Images are at most 10 MB, so the whole file is read once.
      const original = await this.readRange(row.storageKey, 0, row.sizeBytes - 1);
      const stripped = stripMetadata(detected, original);
      if (!stripped.ok) return 'The image structure could not be processed.';
      if (stripped.changed) {
        await this.disk.put(row.storageKey, stripped.bytes, { contentType: row.contentType });
      }
      return { width: dims.width, height: dims.height, durationMs: null, sizeBytes: stripped.bytes.length };
    }
    const duration = await mp4DurationMs((start, end) => this.readRange(row.storageKey, start, end), row.sizeBytes);
    if (duration === null) return 'The video duration could not be read.';
    if (duration > MAX_VIDEO_DURATION_MS) return `Videos may be at most ${MAX_VIDEO_DURATION_MS / 1000} seconds long.`;
    // Video metadata (e.g. QuickTime location atoms) is handled when video purposes open (M9).
    return { width: null, height: null, durationMs: duration, sizeBytes: row.sizeBytes };
  }

  private async readRange(key: string, start: number, end: number): Promise<Buffer> {
    const download = await this.disk.get(key, { range: { start, end } });
    const chunks: Buffer[] = [];
    for await (const chunk of download.body) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
  }
}
