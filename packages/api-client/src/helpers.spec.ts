import type * as Rt from '@hobbi/validation/realtime';
import { expectTypeOf } from 'vitest';
import { createHobbiClient } from './index.js';
import { createTokenRefresher, type TokenPair, type TokenStore } from './auth-refresh.js';
import { ApiError, fieldErrors, toFailure, unwrap } from './errors.js';
import { apiKey, flattenPages, idempotencyKey, nextCursor } from './query.js';
import { createRealtime, type RealtimeEvents, type SocketLike } from './realtime.js';

const problem = (status: number, code: string, extra: object = {}) =>
  new Response(JSON.stringify({ type: `/problems/x`, title: 'x', status, code, ...extra }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });
const tokens = (n: number): TokenPair => ({ tokenType: 'Bearer', accessToken: `access-${n}`, expiresIn: 900, refreshToken: `refresh-token-number-${n}` });

function memoryStore(initial: string | null): TokenStore & { saved: TokenPair[]; cleared: number } {
  let refresh = initial;
  const s = {
    saved: [] as TokenPair[],
    cleared: 0,
    getRefreshToken: async () => refresh,
    setTokens: async (p: TokenPair) => {
      refresh = p.refreshToken;
      s.saved.push(p);
    },
    clear: async () => {
      refresh = null;
      s.cleared++;
    },
  };
  return s;
}

describe('toFailure', () => {
  it('classifies problems by status and maps field errors', () => {
    const r = new Response(null, { status: 400 });
    const f = toFailure({ type: '/p', title: 't', status: 400, code: 'VALIDATION_FAILED', errors: [{ path: 'body.email', message: 'Invalid email' }] }, r);
    expect(f).toMatchObject({ kind: 'validation', fields: { email: 'Invalid email' } });
    expect(toFailure({ type: '/p', title: 't', status: 409, code: 'SESSION_FULL' }, new Response(null, { status: 409 })).kind).toBe('conflict');
    expect(toFailure({ type: '/p', title: 't', status: 422, code: 'CLUB_NOT_VERIFIED' }, new Response(null, { status: 422 })).kind).toBe('rule');
    expect(toFailure(new TypeError('fetch failed')).kind).toBe('network');
    expect(toFailure(undefined, new Response(null, { status: 502 }))).toMatchObject({ kind: 'server', status: 502, problem: null });
  });

  it('reads Retry-After on 429', () => {
    const r = new Response(null, { status: 429, headers: { 'retry-after': '30' } });
    expect(toFailure({ type: '/p', title: 't', status: 429, code: 'RATE_LIMITED' }, r)).toMatchObject({ kind: 'rate_limited', retryAfterSeconds: 30 });
  });

  it('keeps query and path prefixes in field errors', () => {
    expect(fieldErrors({ type: '/p', title: 't', status: 400, code: 'VALIDATION_FAILED', errors: [{ path: 'query.limit', message: 'Too big' }] })).toEqual({ 'query.limit': 'Too big' });
  });
});

describe('unwrap', () => {
  it('returns data and throws ApiError with the problem code', async () => {
    const ok = createHobbiClient({ baseUrl: 'https://api.example.com', fetch: async () => Response.json({ status: 'ok' }) });
    await expect(unwrap(ok.GET('/health/live'))).resolves.toEqual({ status: 'ok' });
    const bad = createHobbiClient({ baseUrl: 'https://api.example.com', fetch: async () => problem(401, 'UNAUTHENTICATED') });
    const err = await unwrap(bad.GET('/v1/me')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('UNAUTHENTICATED');
    expect((err as ApiError).retryable).toBe(false);
  });

  it('turns a thrown fetch into a retryable network failure', async () => {
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch: async () => { throw new TypeError('offline'); } });
    const err = (await unwrap(api.GET('/health/live')).catch((e: unknown) => e)) as ApiError;
    expect(err.failure.kind).toBe('network');
    expect(err.retryable).toBe(true);
  });
});

describe('token refresh', () => {
  it('runs exactly one refresh for many concurrent 401s and replays each request with the new token', async () => {
    const store = memoryStore('refresh-token-number-0');
    let refreshCalls = 0;
    let access = 'access-0';
    const seen: string[] = [];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const path = new URL(req.url).pathname;
      if (path === '/v1/auth/token/refresh') {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 10));
        expect(await req.json()).toEqual({ refreshToken: 'refresh-token-number-0' });
        return Response.json(tokens(1));
      }
      const auth = req.headers.get('authorization');
      seen.push(`${path} ${auth}`);
      if (auth !== 'Bearer access-1') return problem(401, 'UNAUTHENTICATED');
      return Response.json({ status: 'ok' });
    };
    const refresher = createTokenRefresher({ baseUrl: 'https://api.example.com', store, fetch: fetch as typeof globalThis.fetch });
    const api = createHobbiClient({
      baseUrl: 'https://api.example.com',
      fetch: fetch as typeof globalThis.fetch,
      getAccessToken: () => access,
      refreshAccessToken: async () => {
        const t = await refresher.refresh();
        if (t) access = t;
        return t;
      },
    });
    const results = await Promise.all(Array.from({ length: 5 }, () => api.GET('/v1/me')));
    expect(refreshCalls).toBe(1);
    expect(results.every((r) => r.response.status === 200)).toBe(true);
    expect(store.saved.map((p) => p.refreshToken)).toEqual(['refresh-token-number-1']);
    expect(seen.filter((s) => s.endsWith('Bearer access-1'))).toHaveLength(5);
  });

  it('ends the session when the refresh token is rejected, without retrying', async () => {
    const store = memoryStore('refresh-token-number-0');
    const ended: string[] = [];
    const fetch = (async () => problem(401, 'REFRESH_TOKEN_INVALID')) as typeof globalThis.fetch;
    const refresher = createTokenRefresher({ baseUrl: 'https://api.example.com', store, fetch, onSessionEnded: (r) => ended.push(r) });
    await expect(refresher.refresh()).resolves.toBeNull();
    expect(store.cleared).toBe(1);
    expect(ended).toEqual(['refresh_rejected']);
  });

  it('never refreshes on a failed login', async () => {
    let refreshes = 0;
    const api = createHobbiClient({
      baseUrl: 'https://api.example.com',
      fetch: (async () => problem(401, 'INVALID_CREDENTIALS')) as typeof globalThis.fetch,
      refreshAccessToken: async () => {
        refreshes++;
        return 'x';
      },
    });
    const { error } = await api.POST('/v1/auth/login', { body: { email: 'a@example.com', password: 'wrong-password', client: 'native' } });
    expect(error?.code).toBe('INVALID_CREDENTIALS');
    expect(refreshes).toBe(0);
  });

  it('returns the original 401 when the refresh itself fails (offline, rate limited)', async () => {
    const api = createHobbiClient({
      baseUrl: 'https://api.example.com',
      fetch: (async () => problem(401, 'UNAUTHENTICATED')) as typeof globalThis.fetch,
      refreshAccessToken: async () => {
        throw new Error('Token refresh failed with 429');
      },
    });
    const { error, response } = await api.GET('/v1/me');
    expect(response.status).toBe(401);
    expect(error?.code).toBe('UNAUTHENTICATED');
  });

  it('replays a POST body after refreshing', async () => {
    let n = 0;
    const bodies: string[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      bodies.push(await req.text());
      return ++n === 1 ? problem(401, 'UNAUTHENTICATED') : Response.json({}, { status: 200 });
    }) as typeof globalThis.fetch;
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch, refreshAccessToken: async () => 'new' });
    await api.PUT('/v1/me/interests', { body: { categoryIds: [] } });
    expect(bodies).toEqual(['{"categoryIds":[]}', '{"categoryIds":[]}']);
  });
});

describe('query helpers', () => {
  it('builds path-derived keys and cursors', () => {
    expect(apiKey('/v1/me')).toEqual(['hobbi', '/v1/me']);
    expect(apiKey('/v1/me/bookings', { query: { when: 'upcoming' } })).toEqual(['hobbi', '/v1/me/bookings', { query: { when: 'upcoming' } }]);
    expect(nextCursor({ page: { hasMore: true, nextCursor: 'abc' } })).toBe('abc');
    expect(nextCursor({ page: { hasMore: false, nextCursor: null } })).toBeUndefined();
    expect(flattenPages([{ data: [1, 2] }, { data: [3] }])).toEqual([1, 2, 3]);
  });

  it('makes v4 UUID idempotency keys', () => {
    const k = idempotencyKey();
    expect(k).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idempotencyKey()).not.toBe(k);
  });
});

describe('realtime', () => {
  it('connects to the namespace, unwraps envelopes, and reports reconnects', () => {
    const listeners = new Map<string, ((...a: any[]) => void)[]>();
    let uri = '';
    let opts: Record<string, unknown> = {};
    const socket: SocketLike = {
      connected: false,
      on: (e, l) => listeners.set(e, [...(listeners.get(e) ?? []), l]),
      off: (e, l) => listeners.set(e, (listeners.get(e) ?? []).filter((x) => x !== l)),
      connect: () => undefined,
      disconnect: () => undefined,
    };
    const emit = (e: string, ...a: unknown[]) => (listeners.get(e) ?? []).forEach((l) => l(...a));
    let reconnects = 0;
    const rt = createRealtime({
      io: (u, o) => ((uri = u), (opts = o), socket),
      baseUrl: 'http://localhost:3002/',
      withCredentials: true,
      onReconnect: () => reconnects++,
    });
    expect(uri).toBe('http://localhost:3002/realtime');
    expect(opts).toMatchObject({ autoConnect: false, withCredentials: true, transports: ['websocket', 'polling'], upgrade: true });
    createRealtime({ io: (_u, o) => ((opts = o), socket), baseUrl: 'http://x', transports: ['polling'] });
    expect(opts).toMatchObject({ transports: ['polling'], upgrade: false });
    const got: unknown[] = [];
    const off = rt.on('unread.counts', (d) => got.push(d));
    emit('unread.counts', { type: 'unread.counts', occurredAt: '2027-01-01T00:00:00Z', data: { notifications: 2, conversations: 1 } });
    off();
    emit('unread.counts', { type: 'unread.counts', occurredAt: '2027-01-01T00:00:00Z', data: { notifications: 3, conversations: 1 } });
    expect(got).toEqual([{ notifications: 2, conversations: 1 }]);
    emit('connect');
    emit('connect');
    expect(reconnects).toBe(1);
  });

  it('mirrors the server event contracts', () => {
    expectTypeOf<RealtimeEvents['message.removed']>().toEqualTypeOf<Rt.MessageRemovedData>();
    expectTypeOf<RealtimeEvents['conversation.updated']>().toEqualTypeOf<Rt.ConversationUpdatedData>();
    expectTypeOf<RealtimeEvents['session.revoked']>().toEqualTypeOf<Rt.SessionRevokedData>();
    expectTypeOf<RealtimeEvents['unread.counts']>().toEqualTypeOf<Rt.UnreadCountsData>();
    expectTypeOf<RealtimeEvents['conversation.read']>().toEqualTypeOf<Rt.ConversationReadData>();
  });
});

describe('uploadMedia', () => {
  it('initiates with an idempotency key, sends the bytes, then completes', async () => {
    const calls: string[] = [];
    const media = { id: '00000000-0000-4000-8000-000000000001', status: 'pending_moderation' };
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      calls.push(`${req.method} ${new URL(req.url).pathname} ${req.headers.get('idempotency-key') ?? ''}`);
      if (req.url.endsWith('/v1/media/uploads'))
        return Response.json({ media: { ...media, status: 'awaiting_upload' }, upload: { method: 'PUT', url: 'https://bucket/x', headers: { 'content-type': 'image/png' }, expiresAt: '2027-01-01T00:00:00Z' } }, { status: 201 });
      return Response.json(media);
    }) as typeof globalThis.fetch;
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch });
    const puts: string[] = [];
    const { uploadMedia } = await import('./upload.js');
    const done = await uploadMedia(api, { purpose: 'avatar', contentType: 'image/png', sizeBytes: 10, key: 'k-1', put: async (u) => void puts.push(`${u.method} ${u.url}`) });
    expect(done.status).toBe('pending_moderation');
    expect(puts).toEqual(['PUT https://bucket/x']);
    expect(calls).toEqual(['POST /v1/media/uploads k-1', `POST /v1/media/${media.id}/complete `]);
  });

  it('reports a failed byte transfer as a retryable network failure and never completes', async () => {
    const calls: string[] = [];
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      calls.push(new URL(req.url).pathname);
      return Response.json({ media: { id: 'm' }, upload: { method: 'PUT', url: 'https://bucket/x', headers: {}, expiresAt: '2027-01-01T00:00:00Z' } }, { status: 201 });
    }) as typeof globalThis.fetch;
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch });
    const { uploadMedia } = await import('./upload.js');
    const err = (await uploadMedia(api, { purpose: 'avatar', contentType: 'image/png', sizeBytes: 10, put: async () => { throw new Error('offline'); } }).catch((e: unknown) => e)) as ApiError;
    expect(err.retryable).toBe(true);
    expect(calls).toEqual(['/v1/media/uploads']);
  });
});
