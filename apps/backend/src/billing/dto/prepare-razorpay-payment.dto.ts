import { IsIn, IsOptional, IsString, IsObject } from 'class-validator';

export class PrepareRazorpayPaymentDto {
  @IsString()
  @IsOptional()
  plan?: string = 'growth';

  @IsString()
  @IsOptional()
  paymentMethodId?: string;

  @IsString()
  @IsIn(['card', 'upi'])
  @IsOptional()
  methodType?: 'card' | 'upi';

  @IsObject()
  @IsOptional()
  billingDetails?: Record<string, any>;

  @IsString()
  @IsOptional()
  couponCode?: string;
}

