import { Policy } from '@nestjs/authorization';
import type { Principal } from '../auth/principal.js';

/** Campaigns are sent as a club (BR-CMP-1); staff and permission checks run in the service. */
@Policy()
export class CampaignsPolicy {
  clubAccount(user: Principal | null): boolean {
    return user?.accountType === 'club';
  }
}
