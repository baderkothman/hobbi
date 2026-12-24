import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthenticationModule, type SessionRequest } from '@nestjs/authentication';
import { AppConfig } from '../../common/config/app-config.module.js';
import { AccountStatusInterceptor } from './account-status.interceptor.js';
import { AuthController } from './auth.controller.js';
import { BearerAuth, SessionAuth } from './auth.providers.js';
import { AuthService } from './auth.service.js';
import { DrizzleAuthenticationStore } from './auth.store.js';
import { NativeSessions } from './native-sessions.js';
import { AppPasswordResetHandler } from './password-reset.handler.js';
import { PrincipalLoader } from './principal.js';
import { UsersRepository } from './users.repository.js';

type Duration = `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`;

const userAgentOf = (request: SessionRequest) => {
  const header = request.headers['user-agent'];
  return typeof header === 'string' ? header.slice(0, 256) : undefined;
};

/**
 * Identity and sessions (D-002). `@nestjs/authentication` provides the global guard, scrypt
 * hashing, cookie sessions, JWT + rotating refresh tokens and reset links; this module supplies
 * the PostgreSQL store, the credential providers and the `/v1/auth/*` endpoints.
 */
@Module({
  imports: [
    AuthenticationModule.forRootAsync({
      inject: [AppConfig],
      useFactory: ({ env }: AppConfig) => ({
        session: {
          absoluteTtl: env.AUTH_SESSION_TTL as Duration,
          idleTtl: env.AUTH_SESSION_IDLE_TTL as Duration,
          cookie: { secure: env.AUTH_COOKIE_SECURE },
          trustedOrigins: env.CORS_ORIGINS,
          metadata: (request: SessionRequest) => ({ userAgent: userAgentOf(request) }),
        },
        password: { logN: env.AUTH_PASSWORD_LOG_N },
        accessToken: {
          key: env.AUTH_JWT_SECRET,
          issuer: env.AUTH_JWT_ISSUER,
          audience: env.AUTH_JWT_AUDIENCE,
          ttl: env.AUTH_ACCESS_TOKEN_TTL as Duration,
        },
        refreshToken: {
          ttl: env.AUTH_REFRESH_TOKEN_TTL as Duration,
          absoluteTtl: env.AUTH_REFRESH_FAMILY_TTL as Duration,
        },
        passwordReset: { url: env.PASSWORD_RESET_URL, ttl: env.PASSWORD_RESET_TTL as Duration },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    PrincipalLoader,
    UsersRepository,
    NativeSessions,
    DrizzleAuthenticationStore,
    SessionAuth,
    BearerAuth,
    AppPasswordResetHandler,
    AuthService,
    // Restricts accounts pending deletion to allow-listed routes (runs after every guard).
    { provide: APP_INTERCEPTOR, useClass: AccountStatusInterceptor },
  ],
  exports: [PrincipalLoader, UsersRepository, AuthService, NativeSessions],
})
export class AuthModule {}
