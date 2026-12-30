import { describe, expect, it } from 'vitest';
import { newTicketCode, normalizeTicketCode, TICKET_ALPHABET, TICKET_LENGTH } from './ticket-code.js';

describe('ticket codes (FD-17)', () => {
  it('are 8 characters from the alphabet without look-alikes', () => {
    expect(TICKET_ALPHABET).toHaveLength(31);
    expect(TICKET_ALPHABET).not.toMatch(/[ILO01]/);
    for (let i = 0; i < 500; i++) expect(newTicketCode()).toMatch(new RegExp(`^[${TICKET_ALPHABET}]{${TICKET_LENGTH}}$`));
  });

  it('use every character of the alphabet over many draws', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) for (const c of newTicketCode()) seen.add(c);
    expect(seen.size).toBe(TICKET_ALPHABET.length);
  });

  it('ignore case, spaces and hyphens when typed', () => {
    expect(normalizeTicketCode(' k7qx-2m9d ')).toBe('K7QX2M9D');
    expect(normalizeTicketCode('K7QX 2M9D')).toBe('K7QX2M9D');
  });
});
