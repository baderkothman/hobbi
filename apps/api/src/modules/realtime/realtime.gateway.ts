import { Logger } from '@nestjs/common';
import { WsAuthenticator, type JwtClaims, type SessionRecord } from '@nestjs/authentication';
import { WebSocketGateway, type OnGatewayConnection, type OnGatewayDisconnect, type OnGatewayInit } from '@nestjs/websockets';
import { PingRequest, REALTIME_NAMESPACE, type RealtimeErrorAck, type RealtimeErrorCode } from '@hobbi/validation';
import type { Namespace, Socket } from 'socket.io';
import { AppConfig } from '../../common/config/app-config.module.js';
import type { Principal } from '../auth/principal.js';
import { inboxRoom, RealtimeService, userRoom, type RealtimeSocketData } from './realtime.service.js';

/** Client events per socket per window (WEBSOCKET_EVENTS.md, Limits). */
export const EVENT_LIMIT = 20;
export const EVENT_WINDOW_MS = 10_000;
/** Refused events (unknown, malformed or over the limit) before the socket is disconnected. */
export const INVALID_EVENT_LIMIT = 5;
/** `setTimeout` takes at most a signed 32-bit delay. */
const MAX_TIMER_MS = 2_147_483_647;

interface SocketState extends RealtimeSocketData {
  windowStart: number;
  windowCount: number;
  invalid: number;
  expiryTimer?: NodeJS.Timeout;
  expiresAt: number | null;
}

class HandshakeRefused extends Error {
  readonly data = { code: 'UNAUTHORIZED' as const };
  constructor() {
    super('Unauthorized');
  }
}

const isWebSession = (session: unknown): session is SessionRecord =>
  typeof session === 'object' && session !== null && 'userId' in session && 'expiresAt' in session;

/**
 * The `/realtime` namespace (D-008). Realtime only delivers; writes go through REST.
 *
 * - **Handshake** in namespace middleware, before the connection exists: the `__Host-sid` cookie or
 *   `auth.token` (an access JWT) through the same credential providers as HTTP, then an active
 *   account. Accounts awaiting deletion and suspended accounts are refused here, because the
 *   pending-deletion interceptor guards HTTP only. A **cookie** handshake from an `Origin` outside
 *   `CORS_ORIGINS` is refused (cross-site WebSocket hijacking, on both transports). Bearer
 *   handshakes are not origin-checked: the token is not ambient, and React Native always sends an
 *   `Origin` (FRONTEND_API_GAPS G-15).
 * - **Rooms** are joined by the server only: `user:{id}`, and `club:{id}:inbox` for the clubs
 *   whose inbox the user may read.
 * - **Client events** never reach Nest handlers: one per-socket middleware answers `ping`, refuses
 *   everything else, and enforces the event limits. So HTTP guards, pipes and filters never run
 *   on socket traffic.
 */
@WebSocketGateway({ namespace: REALTIME_NAMESPACE })
export class RealtimeGateway implements OnGatewayInit<Namespace>, OnGatewayConnection<Socket>, OnGatewayDisconnect<Socket> {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly origins: Set<string>;

  constructor(
    private readonly wsAuth: WsAuthenticator,
    private readonly realtime: RealtimeService,
    config: AppConfig,
  ) {
    this.origins = new Set(config.env.CORS_ORIGINS);
  }

  afterInit(ns: Namespace): void {
    this.realtime.attach(ns);
    ns.use((socket, next) => {
      this.handshake(socket).then(
        () => next(),
        (error: unknown) => {
          if (!(error instanceof HandshakeRefused)) {
            this.logger.error({ msg: 'realtime handshake failed' }, error instanceof Error ? error.stack : String(error));
          }
          next(new HandshakeRefused());
        },
      );
    });
  }

  private async handshake(socket: Socket): Promise<void> {
    const origin = socket.handshake.headers.origin;
    const result = await this.wsAuth.authenticateConnection(socket, undefined, { required: false });
    const user = result?.user as Principal | undefined;
    if (!result || !user || user.status !== 'active') throw new HandshakeRefused();
    let sessionKey: string;
    let expiresAt: number | null = null;
    if (isWebSession(result.session)) {
      // The cookie is the only ambient credential, so only cookie handshakes must come from a
      // trusted browser origin (cross-site WebSocket hijacking). A bearer token is sent explicitly
      // by its holder, whatever Origin its client adds (React Native sends one; G-15).
      if (origin !== undefined && origin !== '' && !this.origins.has(origin)) throw new HandshakeRefused();
      sessionKey = `w_${result.session.id}`;
    } else {
      const claims = result.session as JwtClaims | undefined;
      if (!claims || typeof claims.sid !== 'string') throw new HandshakeRefused();
      sessionKey = `n_${claims.sid}`;
      expiresAt = typeof claims.exp === 'number' ? claims.exp * 1000 : null;
    }
    const state: SocketState = { userId: user.id, sessionKey, expiresAt, windowStart: Date.now(), windowCount: 0, invalid: 0 };
    socket.data = state;
  }

  async handleConnection(socket: Socket): Promise<void> {
    const state = socket.data as SocketState;
    if (!state?.userId) {
      socket.disconnect(true);
      return;
    }
    socket.use((packet, next) => this.onClientEvent(socket, packet, next));
    if (state.expiresAt !== null) {
      const delay = Math.max(0, Math.min(state.expiresAt - Date.now(), MAX_TIMER_MS));
      state.expiryTimer = setTimeout(() => {
        const envelope = this.realtime.envelope('session.revoked', { reason: 'token_expired' });
        if (envelope) socket.emit('session.revoked', envelope);
        socket.disconnect();
      }, delay);
      state.expiryTimer.unref();
    }
    try {
      const clubs = await this.realtime.inboxClubs(state.userId);
      if (!socket.connected) return;
      await socket.join([userRoom(state.userId), ...clubs.map(inboxRoom)]);
      await this.realtime.pushUserCounts(state.userId);
      for (const clubId of clubs) await this.realtime.pushClubCounts(clubId);
    } catch (error) {
      // Nest drops this promise: a rejection here would be unhandled. Without its rooms the socket is useless.
      this.logger.error({ msg: 'realtime connection setup failed' }, error instanceof Error ? error.stack : String(error));
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket): void {
    const state = socket.data as SocketState | undefined;
    if (state?.expiryTimer) clearTimeout(state.expiryTimer);
  }

  /** The only client event is `ping`. Handled here, never passed on (`next` is not called). */
  private onClientEvent(socket: Socket, packet: unknown[], _next: (error?: Error) => void): void {
    const state = socket.data as SocketState;
    const [event, ...args] = packet;
    const ack = typeof args.at(-1) === 'function' ? (args.pop() as (response: unknown) => void) : undefined;

    const now = Date.now();
    if (now - state.windowStart >= EVENT_WINDOW_MS) {
      state.windowStart = now;
      state.windowCount = 0;
    }
    state.windowCount++;
    if (state.windowCount > EVENT_LIMIT) return this.refuse(socket, ack, 'RATE_LIMITED');
    if (event !== 'ping') return this.refuse(socket, ack, 'UNKNOWN_EVENT');
    if (args.length > 1 || !PingRequest.safeParse(args[0] ?? {}).success) return this.refuse(socket, ack, 'INVALID_PAYLOAD');
    ack?.({ serverTime: new Date(now).toISOString() });
  }

  private refuse(socket: Socket, ack: ((response: unknown) => void) | undefined, code: RealtimeErrorCode): void {
    const state = socket.data as SocketState;
    const response: RealtimeErrorAck = { error: { code } };
    ack?.(response);
    state.invalid++;
    if (state.invalid >= INVALID_EVENT_LIMIT) {
      this.logger.warn({ msg: 'realtime socket disconnected after refused events', userId: state.userId, last: code });
      socket.disconnect(true);
    }
  }
}
