import { z } from 'zod';
import { AccountStatus, AccountType, DisplayName, PASSWORD_MAX_LENGTH } from './auth.js';
import { IsoDate, Timestamp, Uuid } from './common/primitives.js';
import { CategoryView } from './categories.js';

export const MAX_INTERESTS = 20;

/** Lower-case handle: letters, digits, `.` and `_`, 3–30 characters. */
export const Username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._]{3,30}$/, 'Use 3–30 letters, digits, dots or underscores')
  .meta({ description: 'Unique public handle (case-insensitive)', examples: ['alex.runs'] });

/** E.164, e.g. +36301234567. PII: shown to clubs only on approved bookings (BR-BKG-9). */
export const Phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +36301234567')
  .meta({ description: 'Phone number in E.164 format', examples: ['+36301234567'] });

export const GeoPoint = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .meta({ id: 'GeoPoint', examples: [{ lat: 47.4979, lng: 19.0402 }] });
export type GeoPoint = z.infer<typeof GeoPoint>;

/** The owner's view of their avatar: visible to them in any moderation state. */
export const AvatarView = z
  .object({
    mediaId: Uuid,
    status: z.enum(['pending_moderation', 'approved', 'rejected']),
    url: z.string().nullable(),
    urlExpiresAt: Timestamp.nullable(),
  })
  .meta({
    id: 'AvatarView',
    examples: [{ mediaId: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e61', status: 'approved', url: 'https://storage.example.com/…', urlExpiresAt: '2027-01-10T08:15:00Z' }],
  });
export type AvatarView = z.infer<typeof AvatarView>;

export const DeletionStatus = z
  .object({
    status: z.literal('pending_deletion'),
    requestedAt: Timestamp,
    scheduledFor: Timestamp.meta({ description: 'When the account will be anonymized unless the request is cancelled' }),
  })
  .meta({
    id: 'DeletionStatus',
    examples: [{ status: 'pending_deletion', requestedAt: '2027-01-10T08:00:00Z', scheduledFor: '2027-01-24T08:00:00Z' }],
  });
export type DeletionStatus = z.infer<typeof DeletionStatus>;

/** The signed-in account with its private fields. Only ever returned to the account itself. */
export const MeResponse = z
  .object({
    id: Uuid,
    email: z.email(),
    accountType: AccountType,
    status: AccountStatus,
    displayName: z.string(),
    username: z.string().nullable(),
    bio: z.string().nullable(),
    phone: z.string().nullable(),
    dateOfBirth: IsoDate.nullable(),
    city: z.string().nullable(),
    location: GeoPoint.nullable(),
    interests: z.array(CategoryView),
    avatar: AvatarView.nullable(),
    deletion: DeletionStatus.nullable(),
    createdAt: Timestamp,
  })
  .meta({
    id: 'MeResponse',
    examples: [
      {
        id: '3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90',
        email: 'alex@example.com',
        accountType: 'explorer',
        status: 'active',
        displayName: 'Alex',
        username: 'alex.runs',
        bio: 'Weekend climber.',
        phone: null,
        dateOfBirth: '1994-05-17',
        city: 'Budapest',
        location: { lat: 47.4979, lng: 19.0402 },
        interests: [
          { id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', slug: 'sports', name: 'Sports', parentId: null, sortOrder: 10 },
        ],
        avatar: null,
        deletion: null,
        createdAt: '2027-01-02T10:00:00Z',
      },
    ],
  });
export type MeResponse = z.infer<typeof MeResponse>;

/**
 * Partial update: omitted fields stay as they are; `null` clears a nullable field. Email and date
 * of birth cannot be changed here (the 18+ check runs once, at sign-up).
 */
export const UpdateMeRequest = z
  .strictObject({
    displayName: DisplayName.optional(),
    username: Username.nullable().optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    phone: Phone.nullable().optional(),
    city: z.string().trim().min(1).max(100).nullable().optional(),
    location: GeoPoint.nullable().optional(),
    avatarMediaId: Uuid.nullable().optional().meta({
      description: 'An image you uploaded with purpose `avatar`; shown publicly once moderation approves it. `null` removes it.',
    }),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({
    id: 'UpdateMeRequest',
    examples: [{ displayName: 'Alex K.', username: 'alex.runs', city: 'Budapest', location: { lat: 47.4979, lng: 19.0402 } }],
  });
export type UpdateMeRequest = z.infer<typeof UpdateMeRequest>;

export const ReplaceInterestsRequest = z
  .strictObject({
    categoryIds: z
      .array(Uuid)
      .max(MAX_INTERESTS)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'Category ids must be unique' }),
  })
  .meta({
    id: 'ReplaceInterestsRequest',
    examples: [{ categoryIds: ['6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b02'] }],
  });
export type ReplaceInterestsRequest = z.infer<typeof ReplaceInterestsRequest>;

export const InterestsResponse = z
  .object({ data: z.array(CategoryView) })
  .meta({
    id: 'InterestsResponse',
    examples: [
      { data: [{ id: '6f1c2b0a-3d4e-4f5a-8b6c-7d8e9f0a1b01', slug: 'sports', name: 'Sports', parentId: null, sortOrder: 10 }] },
    ],
  });
export type InterestsResponse = z.infer<typeof InterestsResponse>;

export const RequestDeletionRequest = z
  .strictObject({ password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .meta({ id: 'RequestDeletionRequest', examples: [{ password: 'correct-horse-battery' }] });
export type RequestDeletionRequest = z.infer<typeof RequestDeletionRequest>;
