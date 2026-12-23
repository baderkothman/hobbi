import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Who may use account features beyond "any signed-in account" (RBAC_MATRIX, Accounts). */
@Policy()
export class AccountPolicy {
  /** Interests drive explorer recommendations; club and admin accounts have none (BR-ACC-10). */
  manageInterests(user: Principal | null): boolean {
    return user?.accountType === 'explorer';
  }

  /** Explorers and club accounts may delete themselves; admin accounts are managed internally. */
  requestDeletion(user: Principal | null): boolean {
    return user !== null && user.accountType !== 'admin';
  }
}
