import { IsString, IsNumber, Min, IsOptional, IsBoolean, ValidateNested, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PlanFeaturesDto } from './create-subscription-plan.dto.js';
import type { CurrencyPriceEntry } from '../../../database/schemas/subscription-plan.schema.js';

export class UpdateSubscriptionPlanDto {
  @ApiPropertyOptional({ description: 'Display name for the plan' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ description: 'Marketing description of what this tier offers' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Monthly price in INR' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceMonthlyInr?: number;

  @ApiPropertyOptional({ description: 'Monthly price in USD' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceMonthlyUsd?: number;

  @ApiPropertyOptional({ description: 'Yearly price in INR' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceYearlyInr?: number;

  @ApiPropertyOptional({ description: 'Yearly price in USD' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceYearlyUsd?: number;

  @ApiPropertyOptional({
    description: 'Dynamic multi-currency pricing keyed by uppercase ISO-4217 code',
  })
  @IsOptional()
  @IsObject()
  currencyPricing?: Record<string, CurrencyPriceEntry>;

  @ApiPropertyOptional({ description: 'Monthly AI token allowance' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  aiMonthlyTokenLimit?: number;

  @ApiPropertyOptional({ description: 'Default AI monthly spend ceiling in USD' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  aiMonthlySpendCapUsd?: number;

  @ApiPropertyOptional({ type: PlanFeaturesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PlanFeaturesDto)
  features?: PlanFeaturesDto;

  @ApiPropertyOptional({
    description: 'Dynamic database-driven feature entitlements keyed by lowercase snake_case feature keys',
  })
  @IsOptional()
  @IsObject()
  entitlements?: Record<string, boolean>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxContacts?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxCampaignsMonthly?: number;

  @ApiPropertyOptional({ description: 'Maximum R2 object storage limit in bytes for this plan tier' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  storageLimitBytes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}
