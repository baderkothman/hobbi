import { ageOn, LoginRequest, RegisterRequest } from './auth.js';

describe('ageOn', () => {
  it('counts whole years, birthdays included', () => {
    expect(ageOn('2008-12-23', '2026-12-23')).toBe(18);
    expect(ageOn('2008-12-24', '2026-12-23')).toBe(17);
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
  });
});

describe('RegisterRequest', () => {
  const valid = {
    accountType: 'explorer',
    email: '  Alex@Example.COM ',
    password: 'correct-horse-battery',
    displayName: ' Alex ',
    dateOfBirth: '1994-05-17',
  };

  it('normalises email and name, and defaults the client to web', () => {
    expect(RegisterRequest.parse(valid)).toMatchObject({ email: 'alex@example.com', displayName: 'Alex', client: 'web' });
  });

  it('rejects admin sign-up, short passwords, bad dates and unknown fields', () => {
    expect(RegisterRequest.safeParse({ ...valid, accountType: 'admin' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...valid, password: 'short' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...valid, dateOfBirth: '1994-13-01' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...valid, role: 'admin' }).success).toBe(false);
  });
});

describe('LoginRequest', () => {
  it('accepts any non-empty password up to the maximum', () => {
    expect(LoginRequest.safeParse({ email: 'a@example.com', password: 'x' }).success).toBe(true);
    expect(LoginRequest.safeParse({ email: 'a@example.com', password: 'x'.repeat(129) }).success).toBe(false);
  });
});
