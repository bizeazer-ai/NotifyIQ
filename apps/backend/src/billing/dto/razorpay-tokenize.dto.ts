import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export class RazorpayTokenizeDto {
  @IsString()
  @IsIn(['card', 'upi'])
  method: 'card' | 'upi';

  @IsString()
  @IsOptional()
  holderName?: string;

  @IsString()
  @IsOptional()
  expiryMonth?: string;

  @IsString()
  @IsOptional()
  expiryYear?: string;

  @IsString()
  @IsOptional()
  upiId?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsBoolean()
  @IsOptional()
  authorizeViaOrder?: boolean;
}

