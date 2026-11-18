import { IsString, IsOptional, IsObject } from 'class-validator';

export class CreatePaymentIntentDto {
  @IsString()
  @IsOptional()
  plan?: string = 'growth';

  @IsString()
  @IsOptional()
  paymentMethodId?: string;

  @IsObject()
  @IsOptional()
  billingDetails?: Record<string, any>;

  @IsString()
  @IsOptional()
  couponCode?: string;
}

