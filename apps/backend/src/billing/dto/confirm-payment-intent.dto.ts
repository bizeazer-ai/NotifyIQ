import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsObject } from 'class-validator';

export class ConfirmPaymentIntentDto {
  @IsString()
  @IsNotEmpty()
  paymentIntentId: string;

  @IsString()
  @IsOptional()
  plan?: string = 'growth';

  @IsBoolean()
  @IsOptional()
  savePaymentMethod?: boolean = true;

  @IsObject()
  @IsOptional()
  billingDetails?: Record<string, any>;
}

