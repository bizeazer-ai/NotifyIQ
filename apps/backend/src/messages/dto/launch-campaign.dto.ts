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

export interface CampaignWhatsappFlowConfigInput {
  ctaText?: string;
  headerText?: string;
  bodyText?: string;
  footerText?: string;
  templateName?: string;
  languageCode?: string;
  initialScreen?: string;
  initialData?: Record<string, any>;
  draftMode?: boolean;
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
  @IsIn(['broadcast', 'blast', 'template', 'conversational_flow', 'whatsapp_flow'])
  @IsOptional()
  campaignMode?: 'broadcast' | 'blast' | 'template' | 'conversational_flow' | 'whatsapp_flow';

  @IsString()
  @IsOptional()
  flowId?: string;

  @IsOptional()
  flow?: any;

  @IsString()
  @IsOptional()
  whatsappFlowId?: string;

  @IsString()
  @IsIn(['interactive', 'template'])
  @IsOptional()
  whatsappFlowDispatchType?: 'interactive' | 'template';

  @IsObject()
  @IsOptional()
  whatsappFlowConfig?: CampaignWhatsappFlowConfigInput;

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
