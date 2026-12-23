import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AccountsService } from './accounts.service.js';

/**
 * Anonymizes accounts whose deletion grace period has ended (BR-ACC-8). Runs hourly when
 * `JOBS_ENABLED`; safe on several instances because rows are claimed with SKIP LOCKED.
 */
@Injectable()
export class AccountDeletionSweeper {
  private readonly logger = new Logger(AccountDeletionSweeper.name);

  constructor(private readonly accounts: AccountsService) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'account-deletion-sweep', waitForCompletion: true })
  async run(): Promise<void> {
    try {
      const count = await this.accounts.anonymizeDueAccounts();
      if (count > 0) this.logger.log({ msg: 'account deletion sweep', anonymized: count });
    } catch (error) {
      this.logger.error({ msg: 'account deletion sweep failed' }, error instanceof Error ? error.stack : String(error));
    }
  }
}
