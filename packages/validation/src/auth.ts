import { z } from 'zod';
import { Email, IsoDate, Timestamp, Uuid } from './common/primitives.js';

/** Only explorers and clubs can sign up; admins are created by the CLI seed (Q-15). */
export const RegistrableAccountType = z.enum(['explorer', 'club']).meta({ id: 'RegistrableAccountType' });
export const AccountType = z.enum(['explorer', 'club', 'admin']).meta({ id: 'AccountType' });
export const AccountStatus = z
  .enum(['active', 'suspended', 'pending_deletion', 'deleted'])
  .meta({ id: 'AccountStatus' });

/**
 * `web` signs in with the `__Host-sid` cookie; `native` receives an access/refresh token pair
 * (API_STANDARDS §9).
 */
export const ClientKind = z
  .enum(['web', 'native'])
  .meta({ id: 'ClientKind', description: '`web`: cookie session. `native`: bearer access token + rotating refresh token.' });

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** BR-ACC-4. Strength beyond length is not enforced server-side yet. */
export const NewPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH)
  .meta({ description: `New password (${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters)`, examples: ['correct-horse-battery'] });

export const DisplayName = z.string().trim().min(1).max(60).meta({ description: 'Public display name' });

export const RegisterRequest = z
  .strictObject({
    accountType: RegistrableAccountType,
    email: Email,
    password: NewPassword,
    displayName: DisplayName,
    dateOfBirth: IsoDate.meta({
      description: 'Used once to check the 18+ requirement (BR-ACC-2); not shown publicly.',
    }),
    client: ClientKind.default('web'),
  })
  .meta({
    id: 'RegisterRequest',
    examples: [
      {
        accountType: 'explorer',
        email: 'alex@example.com',
        password: 'correct-horse-battery',
        displayName: 'Alex',
        dateOfBirth: '1994-05-17',
        client: 'web',
      },
    ],
  });
export type RegisterRequest = z.infer<typeof RegisterRequest>;

export const LoginRequest = z
  .strictObject({
    email: Email,
    password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    client: ClientKind.default('web'),
  })
  .meta({
    id: 'LoginRequest',
    examples: [{ email: 'alex@example.com', password: 'correct-horse-battery', client: 'native' }],
  });
export type LoginRequest = z.infer<typeof LoginRequest>;

const EXAMPLE_USER = {
  id: '3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90',
  email: 'alex@example.com',
  accountType: 'explorer',
  status: 'active',
  displayName: 'Alex',
} as const;
const EXAMPLE_REFRESH_TOKEN = 'rt_2c9f7f8e5b6a4d1c9e0f3a7b8c6d5e4f1a2b3c4d';
const EXAMPLE_TOKENS = {
  tokenType: 'Bearer',
  accessToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzZjZjMmE5ZSJ9.signature',
  expiresIn: 900,
  refreshToken: EXAMPLE_REFRESH_TOKEN,
} as const;

export const RefreshToken = z.string().min(20).max(512).meta({ description: 'Opaque, single-use refresh token' });

export const RefreshTokenRequest = z
  .strictObject({ refreshToken: RefreshToken })
  .meta({ id: 'RefreshTokenRequest', examples: [{ refreshToken: EXAMPLE_REFRESH_TOKEN }] });
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequest>;

export const LogoutRequest = z
  .strictObject({
    refreshToken: RefreshToken.optional().meta({ description: 'Native clients: revokes this token family.' }),
  })
  .default({})
  .meta({ id: 'LogoutRequest', description: 'Optional body.', examples: [{ refreshToken: EXAMPLE_REFRESH_TOKEN }] });
export type LogoutRequest = z.infer<typeof LogoutRequest>;

export const TokenPair = z
  .object({
    tokenType: z.literal('Bearer'),
    accessToken: z.string().meta({ description: 'JWT; send as `Authorization: Bearer <token>`' }),
    expiresIn: z.int().meta({ description: 'Seconds until the access token expires' }),
    refreshToken: z.string().meta({ description: 'Single use; exchange at `POST /v1/auth/token/refresh`' }),
  })
  .meta({ id: 'TokenPair', examples: [EXAMPLE_TOKENS] });
export type TokenPair = z.infer<typeof TokenPair>;

export const AuthUser = z
  .object({
    id: Uuid,
    email: z.email(),
    accountType: AccountType,
    status: AccountStatus,
    displayName: z.string(),
  })
  .meta({ id: 'AuthUser', examples: [EXAMPLE_USER] });
export type AuthUser = z.infer<typeof AuthUser>;

export const AuthResponse = z
  .object({
    user: AuthUser,
    tokens: TokenPair.optional().meta({ description: 'Present for `client: "native"` only.' }),
  })
  .meta({
    id: 'AuthResponse',
    examples: [{ user: EXAMPLE_USER, tokens: EXAMPLE_TOKENS }],
    description: 'Web sign-ins omit `tokens` and set the session cookie instead.',
  });
export type AuthResponse = z.infer<typeof AuthResponse>;

export const SessionView = z
  .object({
    id: z.string().meta({ description: 'Opaque session id for `DELETE /v1/auth/sessions/{sessionId}`' }),
    kind: ClientKind,
    current: z.boolean(),
    createdAt: Timestamp,
    lastActiveAt: Timestamp.nullable(),
    expiresAt: Timestamp,
    userAgent: z.string().nullable(),
  })
  .meta({
    id: 'SessionView',
    examples: [
      {
        id: 'n_q3Zx8yW1vU2tS5rP0oN9mA',
        kind: 'native',
        current: true,
        createdAt: '2027-01-10T08:00:00Z',
        lastActiveAt: '2027-01-12T19:42:00Z',
        expiresAt: '2027-04-10T08:00:00Z',
        userAgent: 'Hobbi/1.0 (iOS 20.1)',
      },
    ],
  });
export type SessionView = z.infer<typeof SessionView>;

/** Bounded per user, so not paginated. */
export const SessionList = z.object({ data: z.array(SessionView) }).meta({
  id: 'SessionList',
  examples: [
    {
      data: [
        {
          id: 'w_hS3kD9fL2qP0zX7cV5bN1m',
          kind: 'web',
          current: false,
          createdAt: '2027-01-09T12:00:00Z',
          lastActiveAt: '2027-01-12T09:15:00Z',
          expiresAt: '2027-01-16T12:00:00Z',
          userAgent: 'Mozilla/5.0 (Macintosh)',
        },
      ],
    },
  ],
});
export type SessionList = z.infer<typeof SessionList>;

export const SessionIdParam = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);

export const ForgotPasswordRequest = z
  .strictObject({ email: Email })
  .meta({ id: 'ForgotPasswordRequest', examples: [{ email: 'alex@example.com' }] });
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

export const ResetPasswordRequest = z
  .strictObject({
    token: z.string().min(16).max(512).meta({ description: 'The `token` query parameter of the emailed link' }),
    password: NewPassword,
  })
  .meta({
    id: 'ResetPasswordRequest',
    examples: [{ token: 'pr_7d1f0c9b8a7e6d5c4b3a2f1e0d9c8b7a', password: 'a-brand-new-password' }],
  });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export const ChangePasswordRequest = z
  .strictObject({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: NewPassword,
  })
  .meta({
    id: 'ChangePasswordRequest',
    examples: [{ currentPassword: 'correct-horse-battery', newPassword: 'a-brand-new-password' }],
  });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

/** Whole years between `dateOfBirth` and `today` (both `YYYY-MM-DD`, UTC calendar dates). */
export function ageOn(dateOfBirth: string, today: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export const MINIMUM_AGE = 18;
