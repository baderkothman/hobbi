import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Account-type gates for the social graph (RBAC_MATRIX, Social). */
@Policy()
export class SocialPolicy {
  /** BR-SOC-1, BR-CLB-8: only explorers follow, and only they have friends and mutual connections. */
  explorer(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }
}
