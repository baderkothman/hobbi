import type { components } from '@hobbi/api-client';
import * as SecureStore from 'expo-secure-store';

type Ticket = components['schemas']['TicketView'];

/** Only what the ticket screen shows: keeps each keychain value small (SecureStore values should stay well under 2 KB). */
export interface TicketCopy {
  bookingId: string;
  ticketCode: string;
  holderName: string;
  activity: { title: string };
  club: { name: string };
  session: { startsAt: string; timezone: string; venue?: string };
}
export interface SavedTicket {
  ticket: TicketCopy;
  /** When this copy was fetched from the API (ISO). */
  savedAt: string;
}

/**
 * Approved tickets kept on the device so they open without a connection at the venue (UI-UX plan
 * P2.1). The code is a 128-bit bearer secret (BR-BKG-6), so it lives in the keychain/keystore,
 * never in AsyncStorage. Cleared on sign-out together with the refresh token.
 */
const INDEX = 'hobbi.tickets';
const MAX = 20;
const itemKey = (bookingId: string) => `hobbi.ticket.${bookingId}`;

export function toCopy(t: Ticket): TicketCopy {
  return {
    bookingId: t.bookingId,
    ticketCode: t.ticketCode,
    holderName: t.holderName,
    activity: { title: t.activity.title },
    club: { name: t.club.name },
    session: {
      startsAt: t.session.startsAt,
      timezone: t.session.timezone,
      venue: t.session.location ? [t.session.location.name, t.session.location.city].join(', ') : undefined,
    },
  };
}

async function readIndex(): Promise<string[]> {
  try {
    const raw = await SecureStore.getItemAsync(INDEX);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Index updates are read-modify-write on one keychain value. The ticket screen, the background sync and
 * sign-out can run them at the same time, so they go through one queue; otherwise a save can drop
 * another ticket's id and it never shows on the offline start screen.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

/** Saves the ticket; `stored` is false when the device refused it, so the screen never promises offline access it doesn't have. */
export function saveTicket(ticket: Ticket): Promise<SavedTicket & { stored: boolean }> {
  return serial(() => saveNow(ticket));
}

async function saveNow(ticket: Ticket): Promise<SavedTicket & { stored: boolean }> {
  const saved = { ticket: toCopy(ticket), savedAt: new Date().toISOString() };
  try {
    await SecureStore.setItemAsync(itemKey(ticket.bookingId), JSON.stringify(saved));
    const ids = [ticket.bookingId, ...(await readIndex()).filter((id) => id !== ticket.bookingId)];
    for (const old of ids.slice(MAX)) await SecureStore.deleteItemAsync(itemKey(old));
    await SecureStore.setItemAsync(INDEX, JSON.stringify(ids.slice(0, MAX)));
    return { ...saved, stored: true };
  } catch {
    return { ...saved, stored: false };
  }
}

export async function loadTicket(bookingId: string): Promise<SavedTicket | null> {
  try {
    const raw = await SecureStore.getItemAsync(itemKey(bookingId));
    return raw ? (JSON.parse(raw) as SavedTicket) : null;
  } catch {
    return null;
  }
}

export async function savedTicketIds(): Promise<string[]> {
  return readIndex();
}

/** Every saved ticket, soonest session first (for the offline start screen). */
export async function loadSavedTickets(): Promise<SavedTicket[]> {
  const all = await Promise.all((await readIndex()).map(loadTicket));
  return all.filter((t): t is SavedTicket => t !== null).sort((a, b) => Date.parse(a.ticket.session.startsAt) - Date.parse(b.ticket.session.startsAt));
}

/** Keeps only these bookings' tickets (the rest were cancelled, rejected or are past). */
export function keepTickets(bookingIds: readonly string[]): Promise<void> {
  return serial(() => keepNow(bookingIds));
}

async function keepNow(bookingIds: readonly string[]): Promise<void> {
  const keep = new Set(bookingIds);
  const ids = await readIndex();
  try {
    for (const id of ids) if (!keep.has(id)) await SecureStore.deleteItemAsync(itemKey(id));
    await SecureStore.setItemAsync(INDEX, JSON.stringify(ids.filter((id) => keep.has(id))));
  } catch {
    /* best effort */
  }
}

export function clearSavedTickets(): Promise<void> {
  return serial(async () => {
    await keepNow([]);
    await SecureStore.deleteItemAsync(INDEX).catch(() => undefined);
  });
}
