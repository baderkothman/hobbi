import { Injectable, Module, SetMetadata, type ExecutionContext } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { AppConfig } from '../config/app-config.module.js';

const CREDENTIAL_ATTEMPT = 'hobbi:throttle:credential-attempt';
const PASSWORD_RESET_REQUEST = 'hobbi:throttle:password-reset-request';
const MEDIA_UPLOAD_REQUEST = 'hobbi:throttle:media-upload-request';
const INVITATION_REQUEST = 'hobbi:throttle:invitation-request';
const ANNOUNCEMENT_REQUEST = 'hobbi:throttle:announcement-request';
const REPORT_REQUEST = 'hobbi:throttle:report-request';
const BROADCAST_REQUEST = 'hobbi:throttle:broadcast-request';
const MESSAGE_SEND = 'hobbi:throttle:message-send';

/** Sign-in, sign-up and password change: limited per IP and per email (API_STANDARDS §12). */
export const CredentialAttempt = () => SetMetadata(CREDENTIAL_ATTEMPT, true);
/** Password reset requests: limited per IP and per email per hour. */
export const PasswordResetRequest = () => SetMetadata(PASSWORD_RESET_REQUEST, true);
/** Upload initiations: limited per account per hour (API_STANDARDS §12). */
export const MediaUploadRequest = () => SetMetadata(MEDIA_UPLOAD_REQUEST, true);
/** Manager invitations: limited per account per hour, so invitations cannot be used to send spam. */
export const InvitationRequest = () => SetMetadata(INVITATION_REQUEST, true);
/** Session announcements: limited per account per hour, so participants are not flooded with pushes. */
export const AnnouncementRequest = () => SetMetadata(ANNOUNCEMENT_REQUEST, true);
/** Reports: limited per account per hour, so reporting cannot be used to flood the admin queue. */
export const ReportRequest = () => SetMetadata(REPORT_REQUEST, true);
/** Broadcasts to participants: limited per account per hour, so participants are not flooded. */
export const BroadcastRequest = () => SetMetadata(BROADCAST_REQUEST, true);
/** Sent messages: limited per account per minute (API_STANDARDS §12). */
export const MessageSend = () => SetMetadata(MESSAGE_SEND, true);

type Req = { ip?: string; user?: { id?: string }; body?: { email?: unknown } };

const ipKey = (req: Req) => `ip:${req.ip ?? 'unknown'}`;
const emailKey = (req: Req) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `email:${email}` : ipKey(req);
};

/**
 * Limits run after authentication (the guard is registered after the auth module's), so a
 * signed-in caller is limited per account and many users behind one carrier NAT are not
 * throttled together. The in-memory store suits a single instance; multiple instances need a
 * shared store (DECISIONS D-009).
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const user = (req as Req).user;
    return user?.id ? `user:${user.id}` : ipKey(req as Req);
  }

  /** Named throttlers only set `Retry-After-<name>`; clients rely on the standard header (API_STANDARDS §3). */
  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const res = context.switchToHttp().getResponse<{ setHeader?: (name: string, value: string) => void }>();
    res.setHeader?.('Retry-After', String(Math.max(1, Math.ceil(detail.timeToBlockExpire))));
    return super.throwThrottlingException(context, detail);
  }
}

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [AppConfig, Reflector],
      useFactory: (config: AppConfig, reflector: Reflector) => {
        const marked = (key: string) => (context: ExecutionContext) =>
          !reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]);
        const { env } = config;
        return {
          setHeaders: true,
          errorMessage: 'Too many requests; retry after the time in Retry-After.',
          throttlers: [
            { name: 'default', ttl: 60_000, limit: env.RATE_LIMIT_PER_MINUTE },
            {
              name: 'credentialsPerIp',
              ttl: 60_000,
              limit: env.AUTH_RATE_LIMIT_PER_MINUTE,
              skipIf: marked(CREDENTIAL_ATTEMPT),
              getTracker: (req) => ipKey(req as Req),
            },
            {
              name: 'credentialsPerEmail',
              ttl: 60_000,
              limit: env.AUTH_RATE_LIMIT_PER_MINUTE,
              skipIf: marked(CREDENTIAL_ATTEMPT),
              getTracker: (req) => emailKey(req as Req),
            },
            {
              name: 'passwordResetPerIp',
              ttl: 3_600_000,
              limit: env.PASSWORD_RESET_RATE_LIMIT_PER_HOUR,
              skipIf: marked(PASSWORD_RESET_REQUEST),
              getTracker: (req) => ipKey(req as Req),
            },
            {
              name: 'mediaUploadsPerAccount',
              ttl: 3_600_000,
              limit: env.MEDIA_UPLOAD_RATE_LIMIT_PER_HOUR,
              skipIf: marked(MEDIA_UPLOAD_REQUEST),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'reportsPerAccount',
              ttl: 3_600_000,
              limit: env.REPORT_RATE_LIMIT_PER_HOUR,
              skipIf: marked(REPORT_REQUEST),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'announcementsPerAccount',
              ttl: 3_600_000,
              limit: env.ANNOUNCEMENT_RATE_LIMIT_PER_HOUR,
              skipIf: marked(ANNOUNCEMENT_REQUEST),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'messagesPerAccount',
              ttl: 60_000,
              limit: env.MESSAGE_RATE_LIMIT_PER_MINUTE,
              skipIf: marked(MESSAGE_SEND),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'broadcastsPerAccount',
              ttl: 3_600_000,
              limit: env.BROADCAST_RATE_LIMIT_PER_HOUR,
              skipIf: marked(BROADCAST_REQUEST),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'invitationsPerAccount',
              ttl: 3_600_000,
              limit: env.INVITATION_RATE_LIMIT_PER_HOUR,
              skipIf: marked(INVITATION_REQUEST),
              getTracker: (req) => {
                const user = (req as Req).user;
                return user?.id ? `user:${user.id}` : ipKey(req as Req);
              },
            },
            {
              name: 'passwordResetPerEmail',
              ttl: 3_600_000,
              limit: env.PASSWORD_RESET_RATE_LIMIT_PER_HOUR,
              skipIf: marked(PASSWORD_RESET_REQUEST),
              getTracker: (req) => emailKey(req as Req),
            },
          ],
        };
      },
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
})
export class ThrottlingModule {}
