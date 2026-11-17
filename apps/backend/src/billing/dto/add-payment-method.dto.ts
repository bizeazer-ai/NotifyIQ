import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export class AddPaymentMethodDto {
  @IsString()
  @IsIn(['card', 'upi', 'bank_transfer'])
  type: 'card' | 'upi' | 'bank_transfer';

  @IsString()
  @IsIn(['stripe', 'razorpay', 'local'])
  @IsOptional()
  gateway?: 'stripe' | 'razorpay' | 'local';

  @IsString()
  @IsOptional()
  brand?: string;

  @IsString()
  @IsOptional()
  last4?: string;

  @IsString()
  @IsOptional()
  expiryMonth?: string;

  @IsString()
  @IsOptional()
  expiryYear?: string;

  @IsString()
  @IsOptional()
  upiId?: string;

  @IsString()
  @IsOptional()
  holderName?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}

