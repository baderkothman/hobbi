import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for the community (RBAC_MATRIX, Community). Content and staff checks run in the services. */
@Policy()
export class CommunityPolicy {
  /** Explorers act as themselves; club accounts as a club they moderate. Admins take no part. */
  member(user: Principal | null): boolean {
    return user?.accountType === 'explorer' || user?.accountType === 'club';
  }

  /** Likes and membership requests are for explorers. */
  explorer(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }
}
