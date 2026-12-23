import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DRIZZLE, type Database } from '../../database/database.module.js';
import { isUniqueViolation } from '../../database/errors.js';
import { userProfiles, users } from '../../database/schema/index.js';
import { ProblemException } from '../../common/http/problem.exception.js';

export interface NewAccount {
  email: string;
  passwordHash: string;
  accountType: 'explorer' | 'club' | 'admin';
  displayName: string;
  dateOfBirth: string | null;
}

export interface Credentials {
  id: string;
  email: string;
  passwordHash: string | null;
  status: 'active' | 'suspended' | 'pending_deletion' | 'deleted';
}

/** Identity data access for sign-up, sign-in and password changes. */
@Injectable()
export class UsersRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Creates the user and profile in one transaction. 409 `EMAIL_TAKEN` on a duplicate address. */
  async createAccount(account: NewAccount): Promise<string> {
    try {
      return await this.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({ email: account.email, passwordHash: account.passwordHash, accountType: account.accountType })
          .returning({ id: users.id });
        await tx.insert(userProfiles).values({
          userId: user!.id,
          displayName: account.displayName,
          dateOfBirth: account.dateOfBirth,
        });
        return user!.id;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'users_email_lower_uq')) {
        throw ProblemException.conflict('EMAIL_TAKEN', 'Email already registered', 'An account with this email already exists.');
      }
      throw error;
    }
  }

  async findCredentialsByEmail(email: string): Promise<Credentials | null> {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash, status: users.status })
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
      .limit(1);
    return row ?? null;
  }

  async findCredentialsById(id: string): Promise<Credentials | null> {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash, status: users.status })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  /** Accounts that may reset a password: active, or pending deletion (they may still sign in). */
  async findForPasswordReset(email: string): Promise<Credentials | null> {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash, status: users.status })
      .from(users)
      .where(and(eq(sql`lower(${users.email})`, email.toLowerCase()), inArray(users.status, ['active', 'pending_deletion'])))
      .limit(1);
    return row ?? null;
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash, updatedAt: sql`now()` }).where(eq(users.id, userId));
  }
}
