import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for bookings (RBAC_MATRIX, Bookings and Waitlists). Booking-level checks live in the services. */
@Policy()
export class BookingPolicy {
  /** BR-BKG-1: only explorers book, join waitlists and have booking histories. */
  explorer(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }
}
