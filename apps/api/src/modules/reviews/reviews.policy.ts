import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for reviews (RBAC_MATRIX, Reviews). Booking and staff checks run in the service. */
@Policy()
export class ReviewsPolicy {
  explorer(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }

  /** Replies are written as the club (BR-REV-2). */
  clubAccount(user: Principal | null): boolean {
    return user?.accountType === 'club';
  }
}
