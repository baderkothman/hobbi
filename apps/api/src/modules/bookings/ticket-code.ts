import { randomInt } from 'node:crypto';

/**
 * Ticket codes (BR-BKG-6, FD-17): 8 characters from a 31-character alphabet without look-alikes
 * (no I, L, O, 0 or 1), about 40 random bits, so a person can read one aloud at the door. Codes are
 * unique per session; check-in only matches a code within one session, and only club staff can
 * check in. Tickets issued before FD-17 keep their 26-character base32 codes, which stay valid.
 */
export const TICKET_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TICKET_LENGTH = 8;

export function newTicketCode(): string {
  let out = '';
  // randomInt is uniform over the range, so no character is favoured.
  for (let i = 0; i < TICKET_LENGTH; i++) out += TICKET_ALPHABET[randomInt(TICKET_ALPHABET.length)];
  return out;
}

/** What a person types or a scanner reads: case, spaces and hyphens do not matter. */
export function normalizeTicketCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}
