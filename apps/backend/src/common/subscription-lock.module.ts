import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SubscriptionLockService } from './services/subscription-lock.service.js';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [SubscriptionLockService],
  exports: [SubscriptionLockService],
})
export class SubscriptionLockModule {}
