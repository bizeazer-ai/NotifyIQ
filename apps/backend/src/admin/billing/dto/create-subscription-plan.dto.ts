import { IsNotEmpty, IsString, IsNumber, Min, IsOptional, IsBoolean, ValidateNested, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CurrencyPriceEntry } from '../../../database/schemas/subscription-plan.schema.js';

export class PlanFeaturesDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  broadcasting?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  autoReply?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  leadsTracker?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  outboundWebhooks?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  apiKeys?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  aiFeatures?: boolean = false;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  customBranding?: boolean = false;
}

export class CreateSubscriptionPlanDto {
  @ApiProperty({ description: 'Unique plan ID (e.g. growth, enterprise, pro)' })
  @IsString()
  @IsNotEmpty()
  planId: string;

  @ApiProperty({ description: 'Display name for the plan' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ description: 'Marketing description of what this tier offers' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Monthly price in INR (e.g. 3999)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceMonthlyInr?: number;

  @ApiPropertyOptional({ description: 'Monthly price in USD (e.g. 49)' })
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
    description: 'Dynamic multi-currency pricing keyed by uppercase ISO-4217 code (e.g. { INR: { monthly: 3999, yearly: 38390 }, EUR: { monthly: 45, yearly: 432 } })',
  })
  @IsOptional()
  @IsObject()
  currencyPricing?: Record<string, CurrencyPriceEntry>;

  @ApiProperty({ description: 'Monthly AI token allowance (e.g. 500000)' })
  @IsNumber()
  @Min(0)
  aiMonthlyTokenLimit: number;

  @ApiPropertyOptional({ description: 'Default AI monthly spend ceiling in USD', default: 25 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  aiMonthlySpendCapUsd?: number = 25;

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

  @ApiPropertyOptional({ default: 1000 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxContacts?: number = 1000;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxCampaignsMonthly?: number = 50;

  @ApiPropertyOptional({ description: 'Maximum R2 object storage limit in bytes for this plan tier' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  storageLimitBytes?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean = true;
}
