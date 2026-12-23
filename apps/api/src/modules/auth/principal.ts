import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { userProfiles, users } from '../../database/schema/index.js';

/** The signed-in account as every request sees it. Loaded fresh per request, never cached on a session. */
export interface Principal {
  id: string;
  email: string;
  accountType: 'explorer' | 'club' | 'admin';
  status: 'active' | 'suspended' | 'pending_deletion' | 'deleted';
  displayName: string;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: Principal;
    sessionExtra: { user: Principal | null };
  }
}

/** Accounts that may hold a session: suspended and deleted accounts are signed out on their next request (BR-ACC-7). */
export function canHoldSession(principal: Principal | null): principal is Principal {
  return principal !== null && (principal.status === 'active' || principal.status === 'pending_deletion');
}

@Injectable()
export class PrincipalLoader {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async byId(userId: string): Promise<Principal | null> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        accountType: users.accountType,
        status: users.status,
        displayName: userProfiles.displayName,
      })
      .from(users)
      .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    return row ?? null;
  }
}
