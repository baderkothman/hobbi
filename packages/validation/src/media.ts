import { z } from 'zod';
import { Timestamp, Uuid } from './common/primitives.js';
import { paged, PageQuery } from './common/pagination.js';

/**
 * Upload rules (BR-MED-1, Q-12 defaults). The server re-checks every one of them on
 * `completeUpload` against the stored bytes, never trusting what the client declared.
 */
export const IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_CONTENT_TYPES = ['video/mp4', 'video/quicktime'] as const;
export const DOCUMENT_CONTENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 8192;
export const MAX_VIDEO_DURATION_MS = 60_000;

/**
 * Every purpose the platform will use. Each is enabled for uploads by the milestone that owns it
 * (club purposes in M3, post and story media in M9), so a purpose is never accepted before its
 * ownership checks exist.
 */
export const MediaPurpose = z
  .enum(['avatar', 'post', 'story', 'activity_cover', 'club_logo', 'club_cover', 'verification_document'])
  .meta({ id: 'MediaPurpose' });
export type MediaPurpose = z.infer<typeof MediaPurpose>;

/** Purposes `POST /v1/media/uploads` accepts today. */
export const UploadPurpose = z
  .enum(['avatar', 'post', 'story', 'club_logo', 'club_cover', 'activity_cover', 'verification_document'])
  .meta({ id: 'UploadPurpose', description: 'Purposes currently open for upload' });

/** Purposes owned by a club: they need `clubId`. */
export const CLUB_PURPOSES = ['club_logo', 'club_cover', 'activity_cover', 'verification_document'] as const;

export const MediaKind = z.enum(['image', 'video', 'document']).meta({ id: 'MediaKind' });
export const MediaStatus = z
  .enum(['awaiting_upload', 'uploaded', 'pending_moderation', 'approved', 'rejected', 'failed', 'deleted'])
  .meta({ id: 'MediaStatus' });
export type MediaStatus = z.infer<typeof MediaStatus>;

export const MediaContentType = z
  .enum([...IMAGE_CONTENT_TYPES, ...VIDEO_CONTENT_TYPES, 'application/pdf'])
  .meta({ id: 'MediaContentType' });

export const ModerationCaseKind = z.enum(['initial', 'appeal']).meta({ id: 'ModerationCaseKind' });
export const ModerationCaseStatus = z.enum(['open', 'escalated', 'approved', 'rejected']).meta({ id: 'ModerationCaseStatus' });

const EXAMPLE_MEDIA = {
  id: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e61',
  purpose: 'avatar',
  kind: 'image',
  contentType: 'image/png',
  sizeBytes: 48213,
  width: 512,
  height: 512,
  durationMs: null,
  status: 'pending_moderation',
  failureReason: null,
  appealStatus: null,
  url: 'https://storage.example.com/hobbi/media/3f6c2a9e/9a7c1e52?X-Amz-Signature=…',
  urlExpiresAt: '2027-01-10T08:15:00Z',
  createdAt: '2027-01-10T08:00:00Z',
} as const;

export const MediaView = z
  .object({
    id: Uuid,
    purpose: MediaPurpose,
    kind: MediaKind,
    contentType: z.string(),
    sizeBytes: z.int(),
    width: z.int().nullable(),
    height: z.int().nullable(),
    durationMs: z.int().nullable(),
    status: MediaStatus,
    failureReason: z.string().nullable().meta({ description: 'Why validation failed (status `failed`), for the owner' }),
    appealStatus: ModerationCaseStatus.nullable().meta({ description: 'Status of the appeal, if one was made' }),
    url: z
      .string()
      .nullable()
      .meta({ description: 'Short-lived presigned GET URL; null when the caller may not download it yet' }),
    urlExpiresAt: Timestamp.nullable(),
    createdAt: Timestamp,
  })
  .meta({ id: 'MediaView', examples: [EXAMPLE_MEDIA] });
export type MediaView = z.infer<typeof MediaView>;

export const InitiateUploadRequest = z
  .strictObject({
    purpose: UploadPurpose,
    contentType: MediaContentType,
    sizeBytes: z.int().min(1).max(MAX_VIDEO_BYTES),
    clubId: Uuid.optional().meta({
      description:
        'Required for club purposes (`club_logo`, `club_cover`, `activity_cover`, `verification_document`); optional for `post` and `story` (media posted as that club); not allowed otherwise',
    }),
  })
  .superRefine((value, ctx) => {
    const clubPurpose = (CLUB_PURPOSES as readonly string[]).includes(value.purpose);
    const eitherPurpose = value.purpose === 'post' || value.purpose === 'story';
    if (clubPurpose && !value.clubId) ctx.addIssue({ code: 'custom', path: ['clubId'], message: 'Required for this purpose' });
    if (!clubPurpose && !eitherPurpose && value.clubId) ctx.addIssue({ code: 'custom', path: ['clubId'], message: 'Not allowed for this purpose' });
  })
  .meta({
    id: 'InitiateUploadRequest',
    examples: [
      { purpose: 'avatar', contentType: 'image/png', sizeBytes: 48213 },
      { purpose: 'verification_document', contentType: 'application/pdf', sizeBytes: 182044, clubId: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61' },
    ],
  });
export type InitiateUploadRequest = z.infer<typeof InitiateUploadRequest>;

export const PresignedUpload = z
  .object({
    method: z.literal('PUT'),
    url: z.string(),
    headers: z.record(z.string(), z.string()).meta({ description: 'Send exactly these headers with the PUT' }),
    expiresAt: Timestamp,
  })
  .meta({ id: 'PresignedUpload' });

export const InitiateUploadResponse = z
  .object({ media: MediaView, upload: PresignedUpload })
  .meta({
    id: 'InitiateUploadResponse',
    examples: [
      {
        media: { ...EXAMPLE_MEDIA, status: 'awaiting_upload', width: null, height: null, url: null, urlExpiresAt: null },
        upload: {
          method: 'PUT',
          url: 'https://storage.example.com/hobbi/media/3f6c2a9e/9a7c1e52?X-Amz-Signature=…',
          headers: { 'content-type': 'image/png', 'content-length': '48213' },
          expiresAt: '2027-01-10T08:10:00Z',
        },
      },
    ],
  });
export type InitiateUploadResponse = z.infer<typeof InitiateUploadResponse>;

export const CreateAppealRequest = z
  .strictObject({ statement: z.string().trim().min(10).max(1000) })
  .meta({ id: 'CreateAppealRequest', examples: [{ statement: 'This is a photo of me at a climbing gym, not inappropriate content.' }] });
export type CreateAppealRequest = z.infer<typeof CreateAppealRequest>;

// ------------------------------------------------------------------ moderation (admin)

const EXAMPLE_CASE = {
  id: 'c41e8f2a-7b6d-4c5e-9a1f-3e2d1c0b9a87',
  kind: 'initial',
  status: 'open',
  appealStatement: null,
  decisionReason: null,
  createdAt: '2027-01-10T08:01:00Z',
  escalatedAt: null,
  decidedAt: null,
  decidedBy: null,
  media: {
    id: EXAMPLE_MEDIA.id,
    ownerUserId: '3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90',
    purpose: 'avatar',
    kind: 'image',
    contentType: 'image/png',
    sizeBytes: 48213,
    width: 512,
    height: 512,
    durationMs: null,
    status: 'pending_moderation',
    url: EXAMPLE_MEDIA.url,
  },
} as const;

export const ModerationCaseView = z
  .object({
    id: Uuid,
    kind: ModerationCaseKind,
    status: ModerationCaseStatus,
    appealStatement: z.string().nullable(),
    decisionReason: z.string().nullable(),
    createdAt: Timestamp,
    escalatedAt: Timestamp.nullable(),
    decidedAt: Timestamp.nullable(),
    decidedBy: Uuid.nullable(),
    media: z.object({
      id: Uuid,
      ownerUserId: Uuid,
      purpose: MediaPurpose,
      kind: MediaKind,
      contentType: z.string(),
      sizeBytes: z.int(),
      width: z.int().nullable(),
      height: z.int().nullable(),
      durationMs: z.int().nullable(),
      status: MediaStatus,
      url: z.string().nullable().meta({ description: 'Short-lived presigned URL for review' }),
    }),
  })
  .meta({ id: 'ModerationCaseView', examples: [EXAMPLE_CASE] });
export type ModerationCaseView = z.infer<typeof ModerationCaseView>;

export const ModerationCasePage = paged(ModerationCaseView, 'ModerationCasePage', {
  examples: [{ data: [EXAMPLE_CASE], page: { nextCursor: null, hasMore: false } }],
});
export type ModerationCasePage = z.infer<typeof ModerationCasePage>;

export const ModerationCaseQuery = PageQuery.extend({
  status: ModerationCaseStatus.optional().meta({ description: 'Default: open and escalated cases' }),
  kind: ModerationCaseKind.optional(),
});
export type ModerationCaseQuery = z.infer<typeof ModerationCaseQuery>;

export const RejectCaseRequest = z
  .strictObject({ reason: z.string().trim().min(3).max(500) })
  .meta({ id: 'RejectCaseRequest', examples: [{ reason: 'Contains nudity, which avatars may not show.' }] });
export type RejectCaseRequest = z.infer<typeof RejectCaseRequest>;

export const EscalateCaseRequest = z
  .strictObject({ note: z.string().trim().min(3).max(500) })
  .meta({ id: 'EscalateCaseRequest', examples: [{ note: 'Possible minor in image; needs senior review.' }] });
export type EscalateCaseRequest = z.infer<typeof EscalateCaseRequest>;
