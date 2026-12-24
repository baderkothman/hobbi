import { REDACTED, redact, redactString } from './redact.js';

describe('redact', () => {
  it('masks sensitive keys at any depth', () => {
    const out = redact({
      user: { email: 'a@example.com', password: 'hunter2', profile: { phone: '+3612345', city: 'Pécs' } },
      headers: { authorization: 'Bearer abc', cookie: '__Host-sid=xyz' },
      refreshToken: 'r',
      dateOfBirth: '1990-01-01',
    });
    expect(out).toEqual({
      user: { email: REDACTED, password: REDACTED, profile: { phone: REDACTED, city: 'Pécs' } },
      headers: { authorization: REDACTED, cookie: REDACTED },
      refreshToken: REDACTED,
      dateOfBirth: REDACTED,
    });
  });

  it('scrubs tokens, session cookies, signed URLs and emails from free text', () => {
    const text = redactString(
      'auth Bearer eyJhbGciOi.x.y cookie __Host-sid=abc123; mail alex@example.com url https://r2/x?X-Amz-Signature=deadbeef&a=1',
    );
    expect(text).not.toMatch(/eyJhbGciOi|abc123|alex@example\.com|deadbeef/);
    expect(text).toContain('a=1');
  });

  it('masks Expo push tokens in free text', () => {
    expect(redactString('send to ExponentPushToken[abc123XYZ] and ExpoPushToken[q-w_e]')).toBe(
      `send to ExponentPushToken[${REDACTED}] and ExpoPushToken[${REDACTED}]`,
    );
  });

  it('serialises errors safely and handles cycles', () => {
    const cyclic: Record<string, unknown> = { name: 'x' };
    cyclic.self = cyclic;
    expect(redact(cyclic)).toEqual({ name: 'x', self: '[Circular]' });
    const error = redact(new Error('failed for bob@example.com')) as { message: string };
    expect(error.message).toBe(`failed for ${REDACTED}`);
  });
});
