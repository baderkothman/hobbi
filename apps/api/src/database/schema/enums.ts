import { pgEnum } from 'drizzle-orm/pg-core';

/** DATABASE_DESIGN.md §5. Values are append-only: never rename or remove one in place. */
export const accountType = pgEnum('account_type', ['explorer', 'club', 'admin']);
export const userStatus = pgEnum('user_status', ['active', 'suspended', 'pending_deletion', 'deleted']);
export const emailTokenPurpose = pgEnum('email_token_purpose', ['password-reset', 'email-verification']);
