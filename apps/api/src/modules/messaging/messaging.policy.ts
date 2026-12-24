import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gate for messaging (RBAC_MATRIX, Messaging). Participant and staff checks run in the service. */
@Policy()
export class MessagingPolicy {
  /** Explorers message as themselves; club accounts as a club they staff. Admins have no inbox. */
  member(user: Principal | null): boolean {
    return user?.accountType === 'explorer' || user?.accountType === 'club';
  }

  /** Broadcasts are sent as a club (BR-MSG-6). */
  clubAccount(user: Principal | null): boolean {
    return user?.accountType === 'club';
  }
}
