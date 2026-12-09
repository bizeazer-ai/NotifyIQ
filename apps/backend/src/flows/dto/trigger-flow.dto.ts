import { IsString, IsOptional, IsArray, IsBoolean, IsObject } from 'class-validator';

export class TriggerFlowDto {
  @IsString()
  @IsOptional()
  recipientPhone?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  to?: string;

  @IsString()
  @IsOptional()
  recipientName?: string;

  @IsString()
  @IsOptional()
  inputMessage?: string;

  @IsString()
  @IsOptional()
  sentiment?: string;

  @IsString()
  @IsOptional()
  orderId?: string;

  @IsString()
  @IsOptional()
  customerId?: string;

  @IsObject()
  @IsOptional()
  variables?: Record<string, any>;

  @IsObject()
  @IsOptional()
  context?: Record<string, any>;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;

  @IsArray()
  @IsOptional()
  targetWebhookIds?: string[];

  @IsArray()
  @IsOptional()
  externalWebhookUrls?: string[];

  @IsBoolean()
  @IsOptional()
  isSimulation?: boolean;
}
