import { z } from 'zod';
import { GeoPoint, Phone } from './accounts.js';
import { paged, PageQuery } from './common/pagination.js';
import { Email, Timestamp, Uuid } from './common/primitives.js';

// ---------------------------------------------------------------------- roles

/** Q-18. Owners hold all of them implicitly, plus staff management, verification and the subscription. */
export const CLUB_PERMISSIONS = [
  'club.profile',
  'activities.manage',
  'bookings.manage',
  'community.moderate',
  'messaging',
  'campaigns.manage',
  'analytics.view',
  'exports.download',
] as const;
export const ClubPermission = z.enum(CLUB_PERMISSIONS).meta({ id: 'ClubPermission' });
export type ClubPermission = z.infer<typeof ClubPermission>;
export const StaffRole = z.enum(['owner', 'manager']).meta({ id: 'StaffRole' });

const Permissions = z
  .array(ClubPermission)
  .max(CLUB_PERMISSIONS.length)
  .refine((list) => new Set(list).size === list.length, { message: 'Permissions must be unique' });

export const ClubVerificationStatus = z
  .enum(['unverified', 'pending', 'needs_info', 'verified', 'rejected'])
  .meta({ id: 'ClubVerificationStatus' });
export type ClubVerificationStatus = z.infer<typeof ClubVerificationStatus>;

// ---------------------------------------------------------------------- clubs

export const ClubSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens')
  .min(3)
  .max(60)
  .meta({ description: 'URL handle, unique', examples: ['budapest-climbing'] });

const Website = z.url({ protocol: /^https?$/ }).max(300);

export const RegisterClubRequest = z
  .strictObject({
    name: z.string().trim().min(2).max(80),
    slug: ClubSlug.optional().meta({ description: 'Derived from the name when omitted' }),
    description: z.string().trim().max(2000).optional(),
    contactEmail: Email.optional(),
    contactPhone: Phone.optional(),
    website: Website.optional(),
  })
  .meta({
    id: 'RegisterClubRequest',
    examples: [{ name: 'Budapest Climbing Collective', description: 'Indoor and outdoor climbing for all levels.', contactEmail: 'hello@example.com' }],
  });
export type RegisterClubRequest = z.infer<typeof RegisterClubRequest>;

export const UpdateClubRequest = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    contactEmail: Email.nullable().optional(),
    contactPhone: Phone.nullable().optional(),
    website: Website.nullable().optional(),
    logoMediaId: Uuid.nullable().optional().meta({ description: 'Club media with purpose `club_logo`; public once approved' }),
    coverMediaId: Uuid.nullable().optional().meta({ description: 'Club media with purpose `club_cover`; public once approved' }),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({ id: 'UpdateClubRequest', examples: [{ description: 'Climbing sessions every weekday evening.', website: 'https://climb.example.com' }] });
export type UpdateClubRequest = z.infer<typeof UpdateClubRequest>;

export const ClubImage = z
  .object({
    mediaId: Uuid,
    status: z.enum(['pending_moderation', 'approved', 'rejected']),
    url: z.string().nullable(),
    urlExpiresAt: Timestamp.nullable(),
  })
  .meta({ id: 'ClubImage' });

export const ClubViewer = z
  .object({ role: StaffRole, permissions: z.array(ClubPermission) })
  .meta({ id: 'ClubViewer', description: "The caller's own role, present only for the club's staff" });

export const MembershipMode = z.enum(['open', 'approval']).meta({ id: 'MembershipMode' });

/** FRONTEND_API_GAPS G-07 (approved FD-13). */
export const ClubExplorerRelation = z
  .object({
    following: z.boolean(),
    muted: z.boolean().meta({ description: 'Whether the followed club is muted (false when not following)' }),
    membership: z
      .object({ id: Uuid, status: z.enum(['pending', 'active']) })
      .nullable()
      .meta({ description: 'The live membership or pending request; `id` is what `community.withdrawMembershipRequest` takes' }),
  })
  .meta({ id: 'ClubExplorerRelation', description: "The signed-in explorer's own relation to the club" });
export type ClubExplorerRelation = z.infer<typeof ClubExplorerRelation>;

const EXAMPLE_CLUB = {
  id: '5d2e8c1a-9b7f-4e3d-8c2b-1a0f9e8d7c61',
  slug: 'budapest-climbing',
  name: 'Budapest Climbing Collective',
  description: 'Indoor and outdoor climbing for all levels.',
  contactEmail: 'hello@example.com',
  contactPhone: null,
  website: 'https://climb.example.com',
  logo: null,
  cover: null,
  verified: true,
  createdAt: '2027-01-05T09:00:00Z',
  viewer: null,
} as const;

export const ClubView = z
  .object({
    id: Uuid,
    slug: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    contactEmail: z.string().nullable(),
    contactPhone: z.string().nullable(),
    website: z.string().nullable(),
    logo: ClubImage.nullable(),
    cover: ClubImage.nullable(),
    verified: z.boolean(),
    createdAt: Timestamp,
    viewer: ClubViewer.nullable(),
    membershipMode: MembershipMode.optional().meta({
      description: 'Present on `discovery.getClub`: `open` clubs accept members at once, `approval` clubs review requests',
    }),
    explorer: ClubExplorerRelation.nullable()
      .optional()
      .meta({ description: 'Present on `discovery.getClub`: the caller\'s relation when signed in as an explorer, otherwise null' }),
  })
  .meta({ id: 'ClubView', examples: [EXAMPLE_CLUB] });
export type ClubView = z.infer<typeof ClubView>;

export const ClubList = z
  .object({ data: z.array(ClubView) })
  .meta({ id: 'ClubList', examples: [{ data: [{ ...EXAMPLE_CLUB, viewer: { role: 'owner', permissions: [...CLUB_PERMISSIONS] } }] }] });
export type ClubList = z.infer<typeof ClubList>;

// ------------------------------------------------------------------ locations

export const CountryCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2')
  .meta({ examples: ['HU'] });

const LocationFields = {
  name: z.string().trim().min(1).max(80),
  addressLine1: z.string().trim().min(1).max(120),
  addressLine2: z.string().trim().max(120).nullable(),
  city: z.string().trim().min(1).max(80),
  region: z.string().trim().max(80).nullable(),
  postalCode: z.string().trim().max(20).nullable(),
  countryCode: CountryCode,
  location: GeoPoint.meta({ description: 'Used for distance search; required' }),
};

const EXAMPLE_LOCATION = {
  name: 'Main gym',
  addressLine1: 'Váci út 1',
  addressLine2: null,
  city: 'Budapest',
  region: null,
  postalCode: '1132',
  countryCode: 'HU',
  location: { lat: 47.5136, lng: 19.0574 },
} as const;

export const CreateLocationRequest = z
  .strictObject({
    ...LocationFields,
    addressLine2: LocationFields.addressLine2.optional(),
    region: LocationFields.region.optional(),
    postalCode: LocationFields.postalCode.optional(),
  })
  .meta({ id: 'CreateLocationRequest', examples: [EXAMPLE_LOCATION] });
export type CreateLocationRequest = z.infer<typeof CreateLocationRequest>;

export const UpdateLocationRequest = z
  .strictObject({
    name: LocationFields.name.optional(),
    addressLine1: LocationFields.addressLine1.optional(),
    addressLine2: LocationFields.addressLine2.optional(),
    city: LocationFields.city.optional(),
    region: LocationFields.region.optional(),
    postalCode: LocationFields.postalCode.optional(),
    countryCode: CountryCode.optional(),
    location: GeoPoint.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to change' })
  .meta({ id: 'UpdateLocationRequest', examples: [{ name: 'Riverside wall' }] });
export type UpdateLocationRequest = z.infer<typeof UpdateLocationRequest>;

export const LocationView = z
  .object({ id: Uuid, ...LocationFields, createdAt: Timestamp })
  .meta({ id: 'LocationView', examples: [{ id: '7a3c5e1b-2d4f-4a6b-8c9d-0e1f2a3b4c5d', ...EXAMPLE_LOCATION, createdAt: '2027-01-05T09:00:00Z' }] });
export type LocationView = z.infer<typeof LocationView>;

export const LocationList = z
  .object({ data: z.array(LocationView) })
  .meta({ id: 'LocationList', examples: [{ data: [{ id: '7a3c5e1b-2d4f-4a6b-8c9d-0e1f2a3b4c5d', ...EXAMPLE_LOCATION, createdAt: '2027-01-05T09:00:00Z' }] }] });
export type LocationList = z.infer<typeof LocationList>;

// ------------------------------------------------------------------- settings

export const ClubSettings = z
  .object({ membershipMode: MembershipMode.meta({ description: '`open`: joining is immediate; `approval`: staff approve requests' }) })
  .meta({ id: 'ClubSettings', examples: [{ membershipMode: 'approval' }] });
export type ClubSettings = z.infer<typeof ClubSettings>;

export const UpdateClubSettingsRequest = z
  .strictObject({ membershipMode: MembershipMode.optional() })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one setting' })
  .meta({ id: 'UpdateClubSettingsRequest', examples: [{ membershipMode: 'open' }] });
export type UpdateClubSettingsRequest = z.infer<typeof UpdateClubSettingsRequest>;

// ---------------------------------------------------------------------- staff

export const ManagerView = z
  .object({ userId: Uuid, displayName: z.string(), role: StaffRole, permissions: z.array(ClubPermission), since: Timestamp })
  .meta({
    id: 'ManagerView',
    examples: [{ userId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000021', displayName: 'Dana', role: 'owner', permissions: [...CLUB_PERMISSIONS], since: '2027-01-05T09:00:00Z' }],
  });
export const ManagerList = z
  .object({ data: z.array(ManagerView) })
  .meta({
    id: 'ManagerList',
    examples: [{ data: [{ userId: '0b8f9a2e-5c1d-4e3f-8a7b-000000000021', displayName: 'Dana', role: 'owner', permissions: [...CLUB_PERMISSIONS], since: '2027-01-05T09:00:00Z' }] }],
  });
export type ManagerList = z.infer<typeof ManagerList>;

export const UpdateManagerPermissionsRequest = z
  .strictObject({ permissions: Permissions })
  .meta({ id: 'UpdateManagerPermissionsRequest', examples: [{ permissions: ['activities.manage', 'bookings.manage'] }] });
export type UpdateManagerPermissionsRequest = z.infer<typeof UpdateManagerPermissionsRequest>;

export const InviteManagerRequest = z
  .strictObject({ email: Email, permissions: Permissions })
  .meta({ id: 'InviteManagerRequest', examples: [{ email: 'coach@example.com', permissions: ['bookings.manage'] }] });
export type InviteManagerRequest = z.infer<typeof InviteManagerRequest>;

export const InvitationView = z
  .object({
    id: Uuid,
    email: z.string(),
    permissions: z.array(ClubPermission),
    status: z.enum(['pending', 'accepted', 'revoked', 'expired']),
    expiresAt: Timestamp,
    createdAt: Timestamp,
  })
  .meta({
    id: 'InvitationView',
    examples: [{ id: '2b4d6f8a-1c3e-4a5b-9c7d-8e9f0a1b2c3d', email: 'coach@example.com', permissions: ['bookings.manage'], status: 'pending', expiresAt: '2027-01-12T09:00:00Z', createdAt: '2027-01-05T09:00:00Z' }],
  });
export type InvitationView = z.infer<typeof InvitationView>;

export const InvitationList = z
  .object({ data: z.array(InvitationView) })
  .meta({
    id: 'InvitationList',
    examples: [{ data: [{ id: '2b4d6f8a-1c3e-4a5b-9c7d-8e9f0a1b2c3d', email: 'coach@example.com', permissions: ['bookings.manage'], status: 'pending', expiresAt: '2027-01-12T09:00:00Z', createdAt: '2027-01-05T09:00:00Z' }] }],
  });
export type InvitationList = z.infer<typeof InvitationList>;

export const AcceptInvitationRequest = z
  .strictObject({ token: z.string().min(16).max(512).meta({ description: 'The `token` from the invitation email' }) })
  .meta({ id: 'AcceptInvitationRequest', examples: [{ token: 'inv_6f0c9b8a7e6d5c4b3a2f1e0d9c8b7a6f' }] });
export type AcceptInvitationRequest = z.infer<typeof AcceptInvitationRequest>;

// -------------------------------------------------------------- subscriptions

export const SubscriptionStatus = z.enum(['inactive', 'active', 'past_due', 'canceled']).meta({ id: 'SubscriptionStatus' });

export const SubscriptionView = z
  .object({
    status: SubscriptionStatus,
    currentPeriodEnd: Timestamp.nullable(),
    cancelAtPeriodEnd: z.boolean(),
    updatedAt: Timestamp,
  })
  .meta({ id: 'SubscriptionView', examples: [{ status: 'active', currentPeriodEnd: '2027-02-05T00:00:00Z', cancelAtPeriodEnd: false, updatedAt: '2027-01-05T09:00:00Z' }] });
export type SubscriptionView = z.infer<typeof SubscriptionView>;

export const SetSubscriptionRequest = z
  .strictObject({
    status: SubscriptionStatus,
    currentPeriodEnd: Timestamp.nullable().optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
    note: z.string().trim().min(3).max(500).meta({ description: 'Why the status changed (audit log)' }),
  })
  .meta({ id: 'SetSubscriptionRequest', examples: [{ status: 'active', currentPeriodEnd: '2027-02-05T00:00:00Z', note: 'Paid by bank transfer, invoice 2027-014.' }] });
export type SetSubscriptionRequest = z.infer<typeof SetSubscriptionRequest>;

const EXAMPLE_ADMIN_SUBSCRIPTION = {
  club: { id: EXAMPLE_CLUB.id, slug: EXAMPLE_CLUB.slug, name: EXAMPLE_CLUB.name },
  status: 'active',
  currentPeriodEnd: '2027-02-05T00:00:00Z',
  cancelAtPeriodEnd: false,
  updatedAt: '2027-01-05T09:00:00Z',
} as const;

const ClubRef = z.object({ id: Uuid, slug: z.string(), name: z.string() }).meta({ id: 'ClubRef' });

export const AdminSubscriptionView = SubscriptionView.extend({ club: ClubRef }).meta({
  id: 'AdminSubscriptionView',
  examples: [EXAMPLE_ADMIN_SUBSCRIPTION],
});
export type AdminSubscriptionView = z.infer<typeof AdminSubscriptionView>;

export const AdminSubscriptionPage = paged(AdminSubscriptionView, 'AdminSubscriptionPage', {
  examples: [{ data: [EXAMPLE_ADMIN_SUBSCRIPTION], page: { nextCursor: null, hasMore: false } }],
});
export type AdminSubscriptionPage = z.infer<typeof AdminSubscriptionPage>;

export const AdminSubscriptionQuery = PageQuery.extend({ status: SubscriptionStatus.optional() });
export type AdminSubscriptionQuery = z.infer<typeof AdminSubscriptionQuery>;

// ---------------------------------------------------------------- dashboard

export const ClubDashboard = z
  .object({
    club: ClubView,
    verificationStatus: ClubVerificationStatus,
    subscription: SubscriptionView.nullable().meta({ description: 'Owner only; null for managers' }),
    counts: z.object({ managers: z.int(), pendingInvitations: z.int(), locations: z.int() }),
  })
  .meta({
    id: 'ClubDashboard',
    examples: [
      {
        club: { ...EXAMPLE_CLUB, viewer: { role: 'owner', permissions: [...CLUB_PERMISSIONS] } },
        verificationStatus: 'verified',
        subscription: { status: 'active', currentPeriodEnd: '2027-02-05T00:00:00Z', cancelAtPeriodEnd: false, updatedAt: '2027-01-05T09:00:00Z' },
        counts: { managers: 2, pendingInvitations: 1, locations: 1 },
      },
    ],
  });
export type ClubDashboard = z.infer<typeof ClubDashboard>;

// -------------------------------------------------------------- verification

export const VerificationDocumentType = z
  .enum(['business_registration', 'identity', 'proof_of_address', 'other'])
  .meta({ id: 'VerificationDocumentType' });
export const VerificationRequestStatus = z
  .enum(['submitted', 'needs_info', 'approved', 'rejected', 'withdrawn'])
  .meta({ id: 'VerificationRequestStatus' });

const DocumentRef = z.object({ mediaId: Uuid, type: VerificationDocumentType });
const Documents = z
  .array(DocumentRef)
  .max(10)
  .refine((list) => new Set(list.map((d) => d.mediaId)).size === list.length, { message: 'Each document once' });

export const SubmitVerificationRequest = z
  .strictObject({ documents: Documents.min(1), notes: z.string().trim().max(2000).optional() })
  .meta({
    id: 'SubmitVerificationRequest',
    examples: [{ documents: [{ mediaId: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e61', type: 'business_registration' }], notes: 'Registered association since 2019.' }],
  });
export type SubmitVerificationRequest = z.infer<typeof SubmitVerificationRequest>;

export const RespondToInfoRequest = z
  .strictObject({ note: z.string().trim().min(3).max(2000), documents: Documents.optional() })
  .meta({
    id: 'RespondToInfoRequest',
    examples: [{ note: 'Attached the signed registration extract.', documents: [{ mediaId: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e62', type: 'business_registration' }] }],
  });
export type RespondToInfoRequest = z.infer<typeof RespondToInfoRequest>;

export const VerificationDocumentView = z
  .object({
    mediaId: Uuid,
    type: VerificationDocumentType,
    contentType: z.string(),
    sizeBytes: z.int(),
    url: z.string().nullable().meta({ description: 'Short-lived link; admin views only' }),
  })
  .meta({ id: 'VerificationDocumentView' });

const EXAMPLE_REQUEST = {
  id: '4c6e8a0b-2d3f-4e5a-9b6c-7d8e9f0a1b2c',
  status: 'submitted',
  notes: 'Registered association since 2019.',
  responseNote: null,
  infoRequestNote: null,
  decisionNote: null,
  submittedAt: '2027-01-06T10:00:00Z',
  reviewedAt: null,
  documents: [{ mediaId: '9a7c1e52-4b3d-4f6a-8e2d-1c0b9a8f7e61', type: 'business_registration', contentType: 'application/pdf', sizeBytes: 182044, url: null }],
} as const;

export const VerificationRequestView = z
  .object({
    id: Uuid,
    status: VerificationRequestStatus,
    notes: z.string().nullable(),
    responseNote: z.string().nullable(),
    infoRequestNote: z.string().nullable(),
    decisionNote: z.string().nullable(),
    submittedAt: Timestamp,
    reviewedAt: Timestamp.nullable(),
    documents: z.array(VerificationDocumentView),
  })
  .meta({ id: 'VerificationRequestView', examples: [EXAMPLE_REQUEST] });
export type VerificationRequestView = z.infer<typeof VerificationRequestView>;

export const VerificationStatusView = z
  .object({
    status: ClubVerificationStatus,
    current: VerificationRequestView.nullable().meta({ description: 'The open request, if any' }),
    history: z.array(VerificationRequestView).meta({ description: 'Up to 5 earlier requests, newest first' }),
  })
  .meta({ id: 'VerificationStatusView', examples: [{ status: 'pending', current: EXAMPLE_REQUEST, history: [] }] });
export type VerificationStatusView = z.infer<typeof VerificationStatusView>;

export const AdminVerificationRequestView = VerificationRequestView.extend({ club: ClubRef, submittedBy: Uuid.nullable() }).meta({
  id: 'AdminVerificationRequestView',
  examples: [{ ...EXAMPLE_REQUEST, club: EXAMPLE_ADMIN_SUBSCRIPTION.club, submittedBy: '0b8f9a2e-5c1d-4e3f-8a7b-000000000021' }],
});
export type AdminVerificationRequestView = z.infer<typeof AdminVerificationRequestView>;

export const AdminVerificationRequestPage = paged(AdminVerificationRequestView, 'AdminVerificationRequestPage', {
  examples: [{ data: [{ ...EXAMPLE_REQUEST, club: EXAMPLE_ADMIN_SUBSCRIPTION.club, submittedBy: '0b8f9a2e-5c1d-4e3f-8a7b-000000000021' }], page: { nextCursor: null, hasMore: false } }],
});
export type AdminVerificationRequestPage = z.infer<typeof AdminVerificationRequestPage>;

export const AdminVerificationQuery = PageQuery.extend({
  status: VerificationRequestStatus.optional().meta({ description: 'Default: submitted' }),
});
export type AdminVerificationQuery = z.infer<typeof AdminVerificationQuery>;

export const DecisionReasonRequest = z
  .strictObject({ reason: z.string().trim().min(3).max(1000) })
  .meta({ id: 'DecisionReasonRequest', examples: [{ reason: 'The registration extract is older than three months.' }] });
export type DecisionReasonRequest = z.infer<typeof DecisionReasonRequest>;

export const RequestInfoRequest = z
  .strictObject({ note: z.string().trim().min(3).max(1000) })
  .meta({ id: 'RequestInfoRequest', examples: [{ note: 'Please upload a registration extract issued within the last 3 months.' }] });
export type RequestInfoRequest = z.infer<typeof RequestInfoRequest>;
