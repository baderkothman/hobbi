import { createHobbiClient, hasErrorCode, isProblem } from './index.js';

function recordingFetch(response: Response) {
  const calls: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(input instanceof Request ? input : new Request(input, init));
    return response.clone();
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}

describe('createHobbiClient', () => {
  it('calls typed paths on the base URL', async () => {
    const { calls, fetch } = recordingFetch(Response.json({ status: 'ok' }));
    const api = createHobbiClient({ baseUrl: 'http://localhost:3002/', fetch });
    const { data } = await api.GET('/health/live');
    expect(data).toEqual({ status: 'ok' });
    expect(calls[0]!.url).toBe('http://localhost:3002/health/live');
    expect(calls[0]!.headers.get('authorization')).toBeNull();
  });

  it('adds the bearer token for native clients', async () => {
    const { calls, fetch } = recordingFetch(Response.json({ status: 'ok' }));
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch, getAccessToken: async () => 'tok' });
    await api.GET('/health/live');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer tok');
  });

  it('surfaces problem details as typed errors', async () => {
    const problem = { type: '/problems/unauthenticated', title: 'Authentication required', status: 401, code: 'UNAUTHENTICATED' };
    const { fetch } = recordingFetch(
      new Response(JSON.stringify(problem), { status: 401, headers: { 'content-type': 'application/problem+json' } }),
    );
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch });
    const { data, error } = await api.GET('/v1/auth/sessions');
    expect(data).toBeUndefined();
    expect(isProblem(error)).toBe(true);
    expect(hasErrorCode(error, 'UNAUTHENTICATED')).toBe(true);
  });

  it('types the readiness 503 as component status, not a problem', async () => {
    const body = { status: 'error', checks: { database: 'down', storage: 'up' } };
    const { fetch } = recordingFetch(Response.json(body, { status: 503 }));
    const api = createHobbiClient({ baseUrl: 'https://api.example.com', fetch });
    const { error } = await api.GET('/health/ready');
    expect(error).toEqual(body);
    expect(isProblem(error)).toBe(false);
  });
});
