import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PasswordHasher,
  PasswordResetService,
  RefreshTokenError,
  SessionService,
  SignInService,
  TokenService,
  type JwtClaims,
  type SessionRecord,
} from '@nestjs/authentication';
import {
  ageOn,
  MINIMUM_AGE,
  type AuthResponse,
  type AuthUser,
  type ChangePasswordRequest,
  type LoginRequest,
  type RegisterRequest,
  type SessionList,
  type SessionView,
  type TokenPair,
} from '@hobbi/validation';
import { ProblemException } from '../../common/http/problem.exception.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { NativeSessions } from './native-sessions.js';
import { canHoldSession, PrincipalLoader, type Principal } from './principal.js';
import { UsersRepository } from './users.repository.js';

/** What `@CurrentSession()` holds: a cookie session record (web) or verified JWT claims (native). */
export type CurrentAuth = SessionRecord | JwtClaims | undefined;

const isWebSession = (current: CurrentAuth): current is SessionRecord =>
  Boolean(current && 'userId' in current && 'expiresAt' in current);
const nativeHandle = (current: CurrentAuth): string | undefined =>
  current && !isWebSession(current) && typeof current.sid === 'string' ? current.sid : undefined;

/** Public id of a web session: derived from (never equal to) the stored hash, so URLs and logs never carry it. */
const webSessionId = (storedId: string) =>
  `w_${createHash('sha256').update(`web-session:${storedId}`).digest('base64url').slice(0, 22)}`;
const nativeSessionId = (handle: string) => `n_${handle}`;

const invalidCredentials = () =>
  new ProblemException({
    status: HttpStatus.UNAUTHORIZED,
    code: 'INVALID_CREDENTIALS',
    title: 'Invalid credentials',
    detail: 'The email or password is incorrect.',
  });

const refreshInvalid = () =>
  new ProblemException({
    status: HttpStatus.UNAUTHORIZED,
    code: 'REFRESH_TOKEN_INVALID',
    title: 'Refresh token invalid',
    detail: 'Sign in again.',
  });

export function toAuthUser(principal: Principal): AuthUser {
  return {
    id: principal.id,
    email: principal.email,
    accountType: principal.accountType,
    status: principal.status,
    displayName: principal.displayName,
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersRepository,
    private readonly principals: PrincipalLoader,
    private readonly hasher: PasswordHasher,
    private readonly signIn: SignInService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly nativeSessions: NativeSessions,
    private readonly passwordReset: PasswordResetService,
    private readonly realtime: RealtimeService,
  ) {}

  /** BR-ACC-1..4. Under-18 sign-ups are refused before anything is stored. */
  async register(input: RegisterRequest, userAgent: string | undefined): Promise<AuthResponse> {
    const today = new Date().toISOString().slice(0, 10);
    if (input.dateOfBirth > today || ageOn(input.dateOfBirth, today) < MINIMUM_AGE) {
      throw ProblemException.businessRule(
        'AGE_REQUIREMENT_NOT_MET',
        'Age requirement not met',
        `Hobbi accounts are for people aged ${MINIMUM_AGE} or older.`,
      );
    }
    const userId = await this.users.createAccount({
      email: input.email,
      passwordHash: await this.hasher.hash(input.password),
      accountType: input.accountType,
      displayName: input.displayName,
      dateOfBirth: input.dateOfBirth,
    });
    return this.startSession(userId, input.client, userAgent);
  }

  /** Constant-time for unknown emails (the hasher checks a dummy hash). BR-ACC-7 for suspended accounts. */
  async login(input: LoginRequest, userAgent: string | undefined): Promise<AuthResponse> {
    const account = await this.users.findCredentialsByEmail(input.email);
    const valid = await this.hasher.verify(input.password, account?.passwordHash ?? undefined);
    if (!valid || !account || account.status === 'deleted') throw invalidCredentials();
    if (account.status === 'suspended') {
      throw new ProblemException({
        status: HttpStatus.FORBIDDEN,
        code: 'ACCOUNT_SUSPENDED',
        title: 'Account suspended',
        detail: 'This account is suspended. Contact support.',
      });
    }
    if (this.hasher.needsRehash(account.passwordHash!)) {
      await this.users.updatePasswordHash(account.id, await this.hasher.hash(input.password));
    }
    return this.startSession(account.id, input.client, userAgent);
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    try {
      const pair = await this.tokens.refresh(refreshToken, {
        // Runs before the token is spent: suspended or deleted accounts cannot renew.
        claims: async (current, userId) => {
          if (!canHoldSession(await this.principals.byId(userId))) throw refreshInvalid();
          return current;
        },
      });
      return { tokenType: 'Bearer', ...pair };
    } catch (error) {
      if (error instanceof RefreshTokenError || error instanceof ProblemException) throw refreshInvalid();
      throw error;
    }
  }

  async logout(principal: Principal, current: CurrentAuth, refreshToken: string | undefined): Promise<void> {
    if (isWebSession(current)) await this.signIn.signOut();
    const handle = nativeHandle(current);
    if (handle) await this.nativeSessions.revoke(principal.id, handle);
    if (refreshToken) await this.tokens.revoke(refreshToken);
    await this.realtime.revalidateUser(principal.id, 'logout');
  }

  async listSessions(principal: Principal, current: CurrentAuth): Promise<SessionList> {
    const currentWeb = isWebSession(current) ? current.id : undefined;
    const currentNative = nativeHandle(current);
    const web: SessionView[] = (await this.sessions.list(principal.id)).map((session) => ({
      id: webSessionId(session.id),
      kind: 'web',
      current: session.id === currentWeb,
      createdAt: session.createdAt.toISOString(),
      lastActiveAt: session.lastActiveAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      userAgent: typeof session.metadata?.userAgent === 'string' ? session.metadata.userAgent : null,
    }));
    const native: SessionView[] = (await this.nativeSessions.list(principal.id)).map((session) => ({
      id: nativeSessionId(session.handle),
      kind: 'native',
      current: session.handle === currentNative,
      createdAt: session.createdAt.toISOString(),
      lastActiveAt: session.lastUsedAt?.toISOString() ?? null,
      expiresAt: session.expiresAt.toISOString(),
      userAgent: session.userAgent,
    }));
    const data = [...web, ...native].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { data };
  }

  async revokeSession(principal: Principal, sessionId: string): Promise<void> {
    let revoked = false;
    if (sessionId.startsWith('n_')) {
      revoked = await this.nativeSessions.revoke(principal.id, sessionId.slice(2));
    } else if (sessionId.startsWith('w_')) {
      const match = (await this.sessions.list(principal.id)).find((session) => webSessionId(session.id) === sessionId);
      revoked = Boolean(match && (await this.sessions.revoke(match.id, { userId: principal.id })));
    }
    if (!revoked) throw ProblemException.notFound('No such session.');
    await this.realtime.revalidateUser(principal.id, 'revoked');
  }

  /** Ends every other sign-in, web and native, keeping the caller's own, and disconnects their sockets. */
  async revokeOtherSessions(principal: Principal, current: CurrentAuth): Promise<void> {
    await this.endOtherSessions(principal, current);
    await this.realtime.revalidateUser(principal.id, 'revoked');
  }

  private async endOtherSessions(principal: Principal, current: CurrentAuth): Promise<void> {
    if (isWebSession(current)) {
      await this.sessions.revokeAll(principal.id, { except: current.id });
      await this.nativeSessions.revokeAllExcept(principal.id);
    } else {
      await this.sessions.revokeAll(principal.id);
      await this.nativeSessions.revokeAllExcept(principal.id, nativeHandle(current));
    }
  }

  /** BR-ACC-5: a new password ends every other sign-in; the caller's web session gets a new id. */
  async changePassword(principal: Principal, current: CurrentAuth, input: ChangePasswordRequest): Promise<void> {
    const account = await this.users.findCredentialsById(principal.id);
    if (!account || !(await this.hasher.verify(input.currentPassword, account.passwordHash ?? undefined))) {
      throw ProblemException.businessRule('INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    await this.users.updatePasswordHash(principal.id, await this.hasher.hash(input.newPassword));
    await this.endOtherSessions(principal, current);
    if (isWebSession(current)) await this.signIn.rotateSession();
    // After the rotation: a socket on the caller's old web session id reconnects with the new cookie.
    await this.realtime.revalidateUser(principal.id, 'password_changed');
  }

  /** Always succeeds, whether or not the address has an account (BR-ACC-6). */
  requestPasswordReset(email: string): void {
    this.passwordReset.request(email);
  }

  /** Single-use link; success ends every session and token family of the account. */
  async resetPassword(token: string, password: string): Promise<void> {
    const result = await this.passwordReset.reset(token, password);
    if (result) await this.realtime.revalidateUser(result.userId, 'password_changed');
    if (!result) {
      throw new ProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: 'PASSWORD_RESET_INVALID',
        title: 'Reset link invalid or expired',
        detail: 'Request a new password reset link.',
      });
    }
  }

  private async startSession(
    userId: string,
    client: 'web' | 'native',
    userAgent: string | undefined,
  ): Promise<AuthResponse> {
    const principal = await this.principals.byId(userId);
    if (!principal) throw invalidCredentials();
    if (client === 'web') {
      await this.signIn.signIn(userId, { method: 'password' });
      return { user: toAuthUser(principal) };
    }
    const handle = NativeSessions.newHandle();
    const pair = await this.tokens.issue(userId, { method: 'password', claims: { sid: handle } });
    await this.nativeSessions.describe(handle, userAgent);
    return { user: toAuthUser(principal), tokens: { tokenType: 'Bearer', ...pair } };
  }
}
