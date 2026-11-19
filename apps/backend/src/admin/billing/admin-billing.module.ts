import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { AdminBillingController } from './admin-billing.controller.js';
import { AdminBillingService } from './admin-billing.service.js';
import { SubscriptionPlansController } from './subscription-plans.controller.js';
import { SubscriptionPlansService } from './subscription-plans.service.js';
import { PlatformFeaturesController } from './platform-features.controller.js';
import { PlatformFeaturesService } from './platform-features.service.js';
import { AdminAuthModule } from '../auth/admin-auth.module.js';
import { AdminAuditInterceptor } from '../../common/interceptors/admin-audit.interceptor.js';

@Module({
  imports: [DatabaseModule, AdminAuthModule],
  controllers: [AdminBillingController, SubscriptionPlansController, PlatformFeaturesController],
  providers: [
    AdminBillingService,
    SubscriptionPlansService,
    PlatformFeaturesService,
    AdminAuditInterceptor,
  ],
  exports: [AdminBillingService, SubscriptionPlansService, PlatformFeaturesService],
})
export class AdminBillingModule {}
