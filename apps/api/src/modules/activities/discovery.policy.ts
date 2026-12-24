import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for discovery (RBAC_MATRIX, Discovery). */
@Policy()
export class DiscoveryPolicy {
  /** Recommendations come from an explorer's interests and location; other accounts have neither. */
  recommendations(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }
}
