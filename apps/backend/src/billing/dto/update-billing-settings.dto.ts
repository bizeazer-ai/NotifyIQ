import { IsObject, IsOptional, IsString } from 'class-validator';

export class UpdateBillingSettingsDto {
  @IsString()
  @IsOptional()
  currency?: string;

  @IsObject()
  @IsOptional()
  billingDetails?: Record<string, any>;
}

