import { IsArray, IsIn, IsObject, IsOptional, IsString } from 'class-validator';

export interface CampaignRecipientInput {
  phone: string;
  name?: string;
  variables?: Record<string, any>;
}

export interface CampaignWebhookTargetInput {
  id?: string;
  name?: string;
  url: string;
  secret?: string;
  headers?: Record<string, string>;
  events?: string[];
}

export class LaunchCampaignDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  templateName?: string;

  @IsArray()
  @IsOptional()
  contactIds?: string[];

  @IsArray()
  @IsOptional()
  recipientPhones?: string[];

  @IsArray()
  @IsOptional()
  recipients?: CampaignRecipientInput[];

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsString()
  @IsIn(['broadcast', 'blast', 'conversational_flow'])
  @IsOptional()
  campaignMode?: 'broadcast' | 'blast' | 'conversational_flow';

  @IsString()
  @IsOptional()
  flowId?: string;

  @IsOptional()
  flow?: any;

  @IsOptional()
  templateParameters?: any;

  @IsObject()
  @IsOptional()
  externalContext?: Record<string, any>;

  @IsArray()
  @IsOptional()
  targetWebhookIds?: string[];

  @IsArray()
  @IsOptional()
  externalWebhookUrls?: string[];

  @IsArray()
  @IsOptional()
  webhookTargets?: CampaignWebhookTargetInput[];

  @IsString()
  @IsOptional()
  scheduledAt?: string;

  @IsObject()
  @IsOptional()
  metadata?: Record<string, any>;
}
