import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  SessionCookieProvider,
  type JwtClaims,
  type SessionRecord,
} from '@nestjs/authentication';
import { canHoldSession, PrincipalLoader, type Principal } from './principal.js';
import { NativeSessions } from './native-sessions.js';

/** Web: the `__Host-sid` cookie session. Runs first. */
@Injectable()
export class SessionAuth extends SessionCookieProvider<Principal> {
  constructor(
    private readonly principals: PrincipalLoader,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 0 });
  }

  /** Returning null ends the session: suspended and deleted accounts are signed out (BR-ACC-7). */
  protected async validate(session: SessionRecord): Promise<Principal | null> {
    const user = session.extra ? session.extra.user : await this.principals.byId(session.userId);
    return canHoldSession(user) ? user : null;
  }
}

/** Native: `Authorization: Bearer <access JWT>`. A revoked sign-in stops working at once, not at token expiry. */
@Injectable()
export class BearerAuth extends JwtBearerProvider<Principal> {
  constructor(
    private readonly principals: PrincipalLoader,
    private readonly nativeSessions: NativeSessions,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  protected async validate(claims: JwtClaims): Promise<Principal | null> {
    if (!claims.sub || typeof claims.sid !== 'string') return null;
    if (!(await this.nativeSessions.isLive(claims.sid, claims.sub))) return null;
    const user = await this.principals.byId(claims.sub);
    return canHoldSession(user) ? user : null;
  }
}
