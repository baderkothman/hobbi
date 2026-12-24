import type { ErrorCode, ProblemDetails } from '@hobbi/types';

/**
 * Every way an API call can fail, so UIs can branch on `kind` and then on `problem.code`
 * (API_STANDARDS §3–§4). Messages are localized by the apps from `code`, never from `detail`.
 */
export type ApiFailure =
  | { kind: 'network'; cause: unknown }
  | { kind: 'unauthenticated'; problem: ProblemDetails }
  | { kind: 'forbidden'; problem: ProblemDetails }
  | { kind: 'not_found'; problem: ProblemDetails }
  | { kind: 'validation'; problem: ProblemDetails; fields: Record<string, string> }
  | { kind: 'conflict'; problem: ProblemDetails }
  | { kind: 'rule'; problem: ProblemDetails }
  | { kind: 'rate_limited'; problem: ProblemDetails; retryAfterSeconds: number | null }
  | { kind: 'server'; status: number; problem: ProblemDetails | null }
  | { kind: 'unexpected'; status: number; body: unknown };

/** Narrows an `error` returned by the client to RFC 9457 problem details. */
export function isProblem(value: unknown): value is ProblemDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ProblemDetails).status === 'number' &&
    typeof (value as ProblemDetails).code === 'string'
  );
}

/** `true` when `error` is a problem with the given stable code. */
export function hasErrorCode(error: unknown, code: ErrorCode): boolean {
  return isProblem(error) && error.code === code;
}

/**
 * Maps `body.email` → `email` and `body.location.lat` → `location.lat` so form libraries can attach
 * each message to its field. Query and path errors keep their prefix.
 */
export function fieldErrors(problem: ProblemDetails): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of problem.errors ?? []) {
    const key = e.path.startsWith('body.') ? e.path.slice(5) : e.path;
    out[key] ??= e.message;
  }
  return out;
}

/** Classifies a failed response (or a thrown network error) into an {@link ApiFailure}. */
export function toFailure(body: unknown, response?: Response): ApiFailure {
  if (!response) return { kind: 'network', cause: body };
  const status = response.status;
  const problem = isProblem(body) ? body : null;
  if (status >= 500) return { kind: 'server', status, problem };
  if (!problem) return { kind: 'unexpected', status, body };
  switch (status) {
    case 400:
      return { kind: 'validation', problem, fields: fieldErrors(problem) };
    case 401:
      return { kind: 'unauthenticated', problem };
    case 403:
      return { kind: 'forbidden', problem };
    case 404:
      return { kind: 'not_found', problem };
    case 409:
      return { kind: 'conflict', problem };
    case 422:
      return { kind: 'rule', problem };
    case 429: {
      const retry = Number(response.headers.get('retry-after'));
      return { kind: 'rate_limited', problem, retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? retry : null };
    }
    default:
      return { kind: 'unexpected', status, body };
  }
}

/** Thrown by {@link unwrap}; carries the classified failure. */
export class ApiError extends Error {
  readonly failure: ApiFailure;
  constructor(failure: ApiFailure) {
    super(failure.kind === 'network' ? 'Network request failed' : `API request failed (${failure.kind})`);
    this.name = 'ApiError';
    this.failure = failure;
  }
  /** The problem `code`, when the API returned one. */
  get code(): ErrorCode | undefined {
    const f = this.failure;
    return 'problem' in f && f.problem ? f.problem.code : undefined;
  }
  /** Only network errors and 5xx are worth retrying automatically (API_STANDARDS §3). */
  get retryable(): boolean {
    return this.failure.kind === 'network' || this.failure.kind === 'server';
  }
}

type ClientResult<T> = { data?: T; error?: unknown; response: Response };

/**
 * Resolves an openapi-fetch call to its data or throws an {@link ApiError}. Intended as a TanStack
 * Query `queryFn`/`mutationFn` adapter:
 *
 * ```ts
 * queryFn: () => unwrap(api.GET('/v1/me'))
 * ```
 */
export async function unwrap<T>(call: Promise<ClientResult<T>>): Promise<T> {
  let result: ClientResult<T>;
  try {
    result = await call;
  } catch (cause) {
    throw new ApiError({ kind: 'network', cause });
  }
  if (result.error !== undefined || !result.response.ok) throw new ApiError(toFailure(result.error, result.response));
  return result.data as T;
}
