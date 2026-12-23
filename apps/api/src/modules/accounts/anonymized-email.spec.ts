import { AuthUser, Email } from '@hobbi/validation';
import { anonymizedEmail } from './anonymized-email.js';

describe('anonymizedEmail', () => {
  const id = '3f6c2a9e-8d41-4c1b-9f0a-2b7e5d4c1a90';

  it('is accepted by the API email schemas, so responses about deleted users still validate', () => {
    expect(Email.parse(anonymizedEmail(id))).toBe(`deleted+${id}@deleted.invalid`);
    expect(
      AuthUser.safeParse({ id, email: anonymizedEmail(id), accountType: 'explorer', status: 'deleted', displayName: 'Deleted user' }).success,
    ).toBe(true);
  });
});
