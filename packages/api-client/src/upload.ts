import type { components } from '@hobbi/types';
import { ApiError, unwrap } from './errors.js';
import type { HobbiClient } from './index.js';
import { idempotencyKey } from './query.js';

type S = components['schemas'];
export type UploadPurpose = S['UploadPurpose'];
export type MediaContentType = S['MediaContentType'];
export type PresignedUpload = S['PresignedUpload'];
export type MediaView = S['MediaView'];

export interface UploadInput {
  purpose: UploadPurpose;
  contentType: MediaContentType;
  sizeBytes: number;
  /** Required for club purposes (logo, cover, activity cover, verification document). */
  clubId?: string;
  /**
   * Sends the bytes to the presigned URL with exactly the returned method and headers. Web uses
   * XHR (for progress), native uses the platform file uploader. Throw on a non-2xx response.
   */
  put: (upload: PresignedUpload) => Promise<void>;
  /** Reused for a retry of the same upload intent (API_STANDARDS §11). */
  key?: string;
}

/** Size and type limits the UI can check before calling the API (the API stays authoritative). */
export const UPLOAD_LIMITS: Record<UploadPurpose, { types: MediaContentType[]; maxBytes: number }> = {
  avatar: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024 },
  club_logo: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024 },
  club_cover: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024 },
  activity_cover: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 10 * 1024 * 1024 },
  verification_document: { types: ['application/pdf', 'image/jpeg', 'image/png'], maxBytes: 10 * 1024 * 1024 },
  post: { types: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'], maxBytes: 100 * 1024 * 1024 },
  story: { types: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'], maxBytes: 100 * 1024 * 1024 },
};

/**
 * The upload flow (media.initiateUpload → presigned PUT → media.completeUpload). Resolves with the
 * completed media, usually `pending_moderation` (only its owner can see it until approved) or
 * `approved` for private documents. A failed validation resolves with status `failed`.
 */
export async function uploadMedia(api: HobbiClient, input: UploadInput): Promise<MediaView> {
  const key = input.key ?? idempotencyKey();
  const started = await unwrap(
    api.POST('/v1/media/uploads', {
      body: {
        purpose: input.purpose,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        ...(input.clubId ? { clubId: input.clubId } : {}),
      },
      headers: { 'Idempotency-Key': key },
    }),
  );
  try {
    await input.put(started.upload);
  } catch (cause) {
    throw new ApiError({ kind: 'network', cause });
  }
  return unwrap(api.POST('/v1/media/{mediaId}/complete', { params: { path: { mediaId: started.media.id } } }));
}
