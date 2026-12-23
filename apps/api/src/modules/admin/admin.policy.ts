import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Every `/v1/admin/*` operation (BR-ADM-1). Admins have no implicit access elsewhere (RBAC_MATRIX). */
@Policy()
export class AdminPolicy {
  access(user: Principal | null): boolean {
    return user?.accountType === 'admin' && user.status === 'active';
  }
}
