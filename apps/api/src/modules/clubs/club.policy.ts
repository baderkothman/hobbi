import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for club work. Club-scoped checks live in `ClubAccess` (they need the resource). */
@Policy()
export class ClubPolicy {
  /** BR-CLB-1 / Q-01b: only active club accounts register clubs, list their clubs, or join as managers. */
  clubAccount(user: Principal | null): boolean {
    return user?.accountType === 'club' && user.status === 'active';
  }
}
