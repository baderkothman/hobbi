import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../common/config/app-config.module.js';
import { PermanentDeliveryError } from '../../infrastructure/outbox/outbox.module.js';

/** One Expo push message (https://docs.expo.dev/push-notifications/sending-notifications/). */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Entity ids and the notification type only (BR-NTF-5). */
  data: Record<string, string>;
  sound: 'default';
  priority: 'default' | 'high';
}

/** Expo's per-message answer: `ok`, or an error such as `DeviceNotRegistered` (BR-NTF-4). */
export type PushTicket = { status: 'ok'; id?: string } | { status: 'error'; message?: string; details?: { error?: string } };

export interface PushTransport {
  /** Sends up to 100 messages; returns one ticket per message, in order. Throws to have the outbox retry. */
  send(messages: PushMessage[], signal?: AbortSignal): Promise<PushTicket[]>;
}

export { EXPO_BATCH } from './push-batches.js';

/** Development: prints a summary without device tokens or text. */
export class LogPushTransport implements PushTransport {
  private readonly logger = new Logger('Push');

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    this.logger.log({ msg: 'push (log transport)', messages: messages.length, types: [...new Set(messages.map((m) => m.data.type))] });
    return messages.map(() => ({ status: 'ok' as const }));
  }
}

/** Tests: keeps what was sent; `tickets` lets a test script Expo's answers per token. */
export class MemoryPushTransport implements PushTransport {
  readonly sent: PushMessage[] = [];
  readonly tickets = new Map<string, PushTicket>();

  async send(messages: PushMessage[]): Promise<PushTicket[]> {
    this.sent.push(...messages);
    return messages.map((m) => this.tickets.get(m.to) ?? { status: 'ok' as const });
  }
}

/**
 * The Expo Push Service over HTTPS (Q-11): no SDK, no Firebase or APNs keys on the server.
 * 429, 5xx and network failures throw a plain error, so the outbox retries with backoff; other
 * 4xx answers are permanent (dead-lettered). Per-message errors come back as tickets.
 */
export class ExpoPushTransport implements PushTransport {
  constructor(
    private readonly url: string,
    private readonly accessToken: string | undefined,
  ) {}

  async send(messages: PushMessage[], signal?: AbortSignal): Promise<PushTicket[]> {
    let response: Response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'accept-encoding': 'gzip, deflate',
          'content-type': 'application/json',
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(messages),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new Error(`Expo push request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status === 429 || response.status >= 500) {
      throw new Error(`Expo push service answered ${response.status}`);
    }
    if (!response.ok) {
      throw new PermanentDeliveryError(`Expo push service refused the request (${response.status})`);
    }
    const body = (await response.json().catch(() => null)) as { data?: PushTicket[] } | null;
    if (!body || !Array.isArray(body.data) || body.data.length !== messages.length) {
      throw new Error('Expo push service returned an unexpected body');
    }
    return body.data;
  }
}

/** Chooses the transport from `PUSH_TRANSPORT`, like the mail transport. */
@Injectable()
export class PushTransportHolder {
  readonly transport: PushTransport;

  constructor(config: AppConfig) {
    const { env } = config;
    this.transport =
      env.PUSH_TRANSPORT === 'expo'
        ? new ExpoPushTransport(env.EXPO_PUSH_URL, env.EXPO_ACCESS_TOKEN)
        : env.PUSH_TRANSPORT === 'memory'
          ? new MemoryPushTransport()
          : new LogPushTransport();
  }
}
