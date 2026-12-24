/**
 * Log redaction (API_STANDARDS §14). Keys that carry credentials or personal data are masked
 * wherever they appear; free-text strings are scrubbed of bearer tokens, cookies and emails.
 */
const SENSITIVE_KEY =
  /pass(word)?|secret|token|authorization|cookie|session|api[-_]?key|phone|email|date_?of_?birth|dob|signature|x-amz-/i;

const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi;
const COOKIE_PAIR = /\b(__Host-sid|sid)=[^;\s]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SIGNED_QUERY = /([?&]X-Amz-(Signature|Credential|Security-Token)=)[^&\s]+/gi;
/** Expo push tokens identify a device: never in logs. */
const EXPO_TOKEN = /\b(ExponentPushToken|ExpoPushToken)\[[^\]\s]*\]/g;

export const REDACTED = '[REDACTED]';
const MAX_DEPTH = 6;

export function redactString(value: string): string {
  return value
    .replace(BEARER, `$1 ${REDACTED}`)
    .replace(COOKIE_PAIR, `$1=${REDACTED}`)
    .replace(SIGNED_QUERY, `$1${REDACTED}`)
    .replace(EMAIL, REDACTED)
    .replace(EXPO_TOKEN, `$1[${REDACTED}]`);
}

export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[Truncated]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(value.stack ? { stack: redactString(value.stack) } : {}),
    };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1, seen));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(item, depth + 1, seen);
  }
  return out;
}
