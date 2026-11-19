import { Global, Module } from '@nestjs/common';
import { StripeClientService } from './services/stripe-client.service.js';

@Global()
@Module({
  providers: [StripeClientService],
  exports: [StripeClientService],
})
export class StripeClientModule {}
