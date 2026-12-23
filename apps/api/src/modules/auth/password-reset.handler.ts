import { Injectable, Logger } from '@nestjs/common';
import {
  AuthenticationRegistry,
  PasswordResetHandler,
  type PasswordResetAccount,
  type PasswordResetLink,
} from '@nestjs/authentication';
import { Mailer } from '@nestjs/mail';
import { UsersRepository } from './users.repository.js';

/**
 * The app side of `@nestjs/authentication` password resets (BR-ACC-6). The package issues and
 * checks single-use, hashed, expiring tokens; this finds accounts, mails the link directly (it is
 * never written to the outbox or logs in hosted environments) and stores the new hash.
 */
@Injectable()
export class AppPasswordResetHandler extends PasswordResetHandler {
  private readonly logger = new Logger(AppPasswordResetHandler.name);

  constructor(
    private readonly users: UsersRepository,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  async findUser(email: string): Promise<PasswordResetAccount | null> {
    const account = await this.users.findForPasswordReset(email);
    return account ? { id: account.id, email: account.email, passwordHash: account.passwordHash } : null;
  }

  async send(link: PasswordResetLink): Promise<void> {
    const minutes = Math.max(1, Math.round((link.expiresAt.getTime() - Date.now()) / 60_000));
    await this.mailer.send({
      to: link.email,
      subject: 'Reset your Hobbi password',
      text: [
        'Someone asked to reset the password of your Hobbi account.',
        '',
        `Choose a new password here (the link works once, for ${minutes} minutes):`,
        link.url,
        '',
        'If you did not ask for this, ignore this email; your password stays the same.',
      ].join('\n'),
    });
    this.logger.log({ msg: 'password reset link sent', userId: link.userId });
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.users.updatePasswordHash(userId, passwordHash);
  }
}
