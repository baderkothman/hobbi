import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { UserAgent } from '../../common/http/user-agent.decorator.js';
import { CurrentSession, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { ApiBody, ApiParam } from '@nestjs/swagger';
import {
  AuthResponse,
  ChangePasswordRequest,
  ForgotPasswordRequest,
  LoginRequest,
  LogoutRequest,
  RefreshTokenRequest,
  RegisterRequest,
  ResetPasswordRequest,
  SessionIdParam,
  SessionList,
  TokenPair,
} from '@hobbi/validation';
import { CredentialAttempt, PasswordResetRequest } from '../../common/throttling/throttling.module.js';
import { AllowPendingDeletion } from './account-status.interceptor.js';
import { ApiEndpoint } from '../../common/swagger/api-endpoint.decorator.js';
import { AuthService, type CurrentAuth } from './auth.service.js';
import type { Principal } from './principal.js';

const SELF = 'Any signed-in account, acting on its own sessions only.';

@Controller({ path: 'auth' })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @CredentialAttempt()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.register',
    summary: 'Create an explorer or club account and sign in',
    description: [
      'Creates the account and its profile, then signs in: `client: "web"` sets the `__Host-sid` session cookie; `client: "native"` returns a token pair.',
      '',
      '**Rules:** explorers and club accounts must be 18 or older (BR-ACC-2), checked against today in UTC; an under-18 date of birth is refused and not stored. Admin accounts cannot be created here. Emails are case-insensitive and unique. Rate-limited per IP and per email.',
    ].join('\n'),
    auth: 'public',
    access: 'Anyone.',
    success: { status: 201, description: 'Account created and signed in', schema: AuthResponse },
    errors: {
      409: '`EMAIL_TAKEN`: an account with this email exists',
      422: '`AGE_REQUIREMENT_NOT_MET`',
      403: '`CSRF_REJECTED`: a browser sign-up from an untrusted origin',
    },
  })
  register(@Body({ schema: RegisterRequest }) body: RegisterRequest, @UserAgent() userAgent?: string) {
    return this.auth.register(body, userAgent);
  }

  @Post('login')
  @CredentialAttempt()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.login',
    summary: 'Sign in with email and password',
    description: [
      '`client: "web"` sets the `__Host-sid` cookie (HttpOnly, Secure, SameSite=Lax) and replaces any previous session of this browser. `client: "native"` returns `{ accessToken, refreshToken }`; keep both in secure storage.',
      '',
      '**Rules:** unknown emails and wrong passwords get the same answer, in the same time. Suspended accounts are refused (BR-ACC-7). Rate-limited per IP and per email.',
    ].join('\n'),
    auth: 'public',
    access: 'Anyone.',
    success: { status: 200, description: 'Signed in', schema: AuthResponse },
    errors: {
      401: '`INVALID_CREDENTIALS`',
      403: '`ACCOUNT_SUSPENDED`, or `CSRF_REJECTED` for a browser sign-in from an untrusted origin',
    },
  })
  login(@Body({ schema: LoginRequest }) body: LoginRequest, @UserAgent() userAgent?: string) {
    return this.auth.login(body, userAgent);
  }

  // Not a credential attempt: refresh tokens are high-entropy, and native clients refresh routinely.
  @Post('token/refresh')
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.refreshToken',
    summary: 'Exchange a refresh token for a new token pair (native)',
    description:
      'Refresh tokens are single use: the response carries the successor. Presenting a token that was already used (a stolen copy, or two concurrent refreshes) revokes the whole sign-in, and both parties must sign in again. Suspended and deleted accounts cannot refresh.',
    auth: 'public',
    access: 'Anyone holding a valid refresh token.',
    success: { status: 200, description: 'A new token pair', schema: TokenPair },
    errors: { 401: '`REFRESH_TOKEN_INVALID`: unknown, expired, reused or revoked' },
  })
  refresh(@Body({ schema: RefreshTokenRequest }) body: RefreshTokenRequest) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('logout')
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiBody({ required: false, schema: { $ref: '#/components/schemas/LogoutRequest' } })
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.logout',
    summary: 'Sign out of this browser or device',
    description:
      'Web: ends the cookie session and clears the cookie. Native: revokes the current sign-in (its access tokens stop working immediately); also pass `refreshToken` to revoke that token family.',
    auth: 'required',
    access: SELF,
    success: { status: 204, description: 'Signed out' },
  })
  async logout(
    @CurrentUser() user: Principal,
    @CurrentSession() session: CurrentAuth,
    @Body({ schema: LogoutRequest }) body: LogoutRequest,
  ): Promise<void> {
    await this.auth.logout(user, session, body?.refreshToken);
  }

  @Get('sessions')
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.listSessions',
    summary: 'List my active sessions',
    description:
      'Web cookie sessions and native sign-ins that are still live, newest first, with `current` marking the caller. Not paginated: the list is bounded per account.',
    auth: 'required',
    access: SELF,
    success: { status: 200, description: 'Active sessions', schema: SessionList },
  })
  listSessions(@CurrentUser() user: Principal, @CurrentSession() session: CurrentAuth) {
    return this.auth.listSessions(user, session);
  }

  @Delete('sessions/:sessionId')
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiParam({ name: 'sessionId', description: 'An `id` from `GET /v1/auth/sessions`', schema: { type: 'string' } })
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.revokeSession',
    summary: 'Revoke one of my sessions',
    description: 'Ends the session immediately. Revoking the current one signs the caller out.',
    auth: 'required',
    access: `${SELF} Another account's session id answers 404.`,
    success: { status: 204, description: 'Revoked' },
    errors: { 404: '`NOT_FOUND`: no such live session for this account' },
  })
  async revokeSession(
    @CurrentUser() user: Principal,
    @Param('sessionId', { schema: SessionIdParam }) sessionId: string,
  ): Promise<void> {
    await this.auth.revokeSession(user, sessionId);
  }

  @Post('sessions/revoke-others')
  @Can.Anyone()
  @AllowPendingDeletion()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.revokeOtherSessions',
    summary: 'Sign out everywhere else',
    description: 'Ends every other web session and native sign-in of the account, keeping the caller’s own.',
    auth: 'required',
    access: SELF,
    success: { status: 204, description: 'Other sessions revoked' },
  })
  async revokeOthers(@CurrentUser() user: Principal, @CurrentSession() session: CurrentAuth): Promise<void> {
    await this.auth.revokeOtherSessions(user, session);
  }

  @Post('password/forgot')
  @PasswordResetRequest()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.requestPasswordReset',
    summary: 'Email a password reset link',
    description:
      'Always answers 204, whether or not the address has an account, so accounts cannot be discovered (BR-ACC-6). The link is single use and expires after 30 minutes. Rate-limited per IP and per email per hour.',
    auth: 'public',
    access: 'Anyone.',
    success: { status: 204, description: 'If the account exists, a link was sent' },
  })
  requestPasswordReset(@Body({ schema: ForgotPasswordRequest }) body: ForgotPasswordRequest): void {
    this.auth.requestPasswordReset(body.email);
  }

  @Post('password/reset')
  @CredentialAttempt()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.resetPassword',
    summary: 'Set a new password with a reset link token',
    description:
      'Consumes the token from the emailed link and sets the new password. Every session and native sign-in of the account ends (BR-ACC-5); sign in again afterwards. A link stops working once the password changes by any route.',
    auth: 'public',
    access: 'Anyone holding a valid reset token.',
    success: { status: 204, description: 'Password changed' },
    errors: { 400: '`PASSWORD_RESET_INVALID`, or `VALIDATION_FAILED`' },
  })
  async resetPassword(@Body({ schema: ResetPasswordRequest }) body: ResetPasswordRequest): Promise<void> {
    await this.auth.resetPassword(body.token, body.password);
  }

  @Post('password/change')
  @Can.Anyone()
  @CredentialAttempt()
  @ApiEndpoint({
    tag: 'Authentication',
    operationId: 'auth.changePassword',
    summary: 'Change my password',
    description:
      'Requires the current password. Every other session and native sign-in ends (BR-ACC-5); the caller stays signed in, and a web caller’s session gets a new id.',
    auth: 'required',
    access: SELF,
    success: { status: 204, description: 'Password changed' },
    errors: { 422: '`INVALID_CREDENTIALS`: the current password is wrong' },
  })
  async changePassword(
    @CurrentUser() user: Principal,
    @CurrentSession() session: CurrentAuth,
    @Body({ schema: ChangePasswordRequest }) body: ChangePasswordRequest,
  ): Promise<void> {
    await this.auth.changePassword(user, session, body);
  }
}
