import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { MediaModule } from '../media/media.module.js';
import { AccountDeletionSweeper } from './account-deletion.sweeper.js';
import { AccountPolicy } from './account.policy.js';
import { AccountsController } from './accounts.controller.js';
import { AccountsRepository } from './accounts.repository.js';
import { AccountsService } from './accounts.service.js';

@Module({
  imports: [AuthModule, CategoriesModule, MediaModule],
  controllers: [AccountsController],
  providers: [AccountsRepository, AccountsService, AccountPolicy, AccountDeletionSweeper],
  exports: [AccountsService],
})
export class AccountsModule {}
