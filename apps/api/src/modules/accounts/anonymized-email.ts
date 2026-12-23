/**
 * The address an anonymized account keeps (DATABASE_DESIGN §7). `.invalid` is reserved by
 * RFC 2606 and never deliverable; the dotted domain keeps it valid for the API's email schemas,
 * so responses that include a deleted user (e.g. admin lists) still validate.
 */
export const ANONYMIZED_EMAIL_DOMAIN = 'deleted.invalid';

export function anonymizedEmail(userId: string): string {
  return `deleted+${userId}@${ANONYMIZED_EMAIL_DOMAIN}`;
}
