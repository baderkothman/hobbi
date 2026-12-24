import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Analytics and exports belong to club staff (RBAC_MATRIX); permission checks run in the services. */
@Policy()
export class AnalyticsPolicy {
  clubAccount(user: Principal | null): boolean {
    return user?.accountType === 'club';
  }
}
