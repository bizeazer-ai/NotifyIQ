import { IsString, IsNumber, Min, IsOptional, IsBoolean, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { PlanFeaturesDto } from './create-subscription-plan.dto.js';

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

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}
