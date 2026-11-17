import { IsString, IsOptional, IsObject } from 'class-validator';

export class CheckoutDto {
  @IsString()
  @IsOptional()
  plan?: string = 'growth';

  @IsObject()
  @IsOptional()
  billingDetails?: Record<string, any>;
}
