import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  WHATSAPP_FLOW_CATEGORIES,
  type ExternalFlowAuthConfig,
  type ExternalFlowAuthType,
  type ExternalFlowOperationConfig,
  type WhatsappFlowDynamicConfig,
  type WhatsappFlowFollowUpConfig,
} from '../../database/schemas/whatsapp-flow.schema.js';

export class WhatsappFlowWebhookTargetDto {
  @IsString()
  @IsOptional()
  id?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  url?: string;

  @IsString()
  @IsOptional()
  secret?: string;

  @IsObject()
  @IsOptional()
  headers?: Record<string, string>;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  events?: string[];
}

export class BatchWhatsappFlowRecipientDto {
  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  to?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsObject()
  @IsOptional()
  initialData?: Record<string, any>;

  @IsObject()
  @IsOptional()
  externalContext?: Record<string, any>;
}

export class CreateWhatsappFlowDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsArray()
  @IsIn(WHATSAPP_FLOW_CATEGORIES, { each: true })
  categories: string[];

  @IsObject()
  @IsOptional()
  flowJson?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  isDynamic?: boolean;

  @IsString()
  @IsOptional()
  endpointUri?: string;

  @IsObject()
  @IsOptional()
  dynamicConfig?: WhatsappFlowDynamicConfig;

  @IsObject()
  @IsOptional()
  followUpConfig?: WhatsappFlowFollowUpConfig;
}

export class UpdateFlowAssetsDto {
  @IsObject()
  @IsNotEmpty()
  flowJson: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  isDynamic?: boolean;

  @IsString()
  @IsOptional()
  endpointUri?: string;

  @IsObject()
  @IsOptional()
  dynamicConfig?: WhatsappFlowDynamicConfig;

  @IsObject()
  @IsOptional()
  followUpConfig?: WhatsappFlowFollowUpConfig;
}

export class UpdateWhatsappFlowConfigDto {
  @IsBoolean()
  @IsOptional()
  isDynamic?: boolean;

  @IsString()
  @IsOptional()
  endpointUri?: string;

  @IsObject()
  @IsOptional()
  dynamicConfig?: WhatsappFlowDynamicConfig;

  @IsObject()
  @IsOptional()
  followUpConfig?: WhatsappFlowFollowUpConfig;
}

export class SendWhatsappFlowDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsIn(['interactive', 'template'])
  @IsOptional()
  dispatchType?: 'interactive' | 'template';

  @IsString()
  @IsOptional()
  headerText?: string;

  @IsString()
  @IsOptional()
  bodyText?: string;

  @IsString()
  @IsOptional()
  footerText?: string;

  @IsString()
  @IsOptional()
  ctaText?: string;

  @IsString()
  @IsOptional()
  initialScreen?: string;

  @IsObject()
  @IsOptional()
  initialData?: Record<string, any>;

  @IsObject()
  @IsOptional()
  externalContext?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  draftMode?: boolean;

  /** Required when dispatchType === 'template' (outside 24h customer service window) */
  @IsString()
  @IsOptional()
  templateName?: string;

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsString()
  @IsOptional()
  campaignId?: string;

  @IsString()
  @IsOptional()
  automationFlowId?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  targetWebhookIds?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  externalWebhookUrls?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WhatsappFlowWebhookTargetDto)
  @IsOptional()
  webhookTargets?: WhatsappFlowWebhookTargetDto[];
}

export class SendBatchWhatsappFlowDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BatchWhatsappFlowRecipientDto)
  recipients: BatchWhatsappFlowRecipientDto[];

  @IsString()
  @IsIn(['interactive', 'template'])
  @IsOptional()
  dispatchType?: 'interactive' | 'template';

  @IsString()
  @IsOptional()
  headerText?: string;

  @IsString()
  @IsOptional()
  bodyText?: string;

  @IsString()
  @IsOptional()
  footerText?: string;

  @IsString()
  @IsOptional()
  ctaText?: string;

  @IsString()
  @IsOptional()
  initialScreen?: string;

  @IsObject()
  @IsOptional()
  initialData?: Record<string, any>;

  @IsObject()
  @IsOptional()
  externalContext?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  draftMode?: boolean;

  @IsString()
  @IsOptional()
  templateName?: string;

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsString()
  @IsOptional()
  campaignId?: string;

  @IsString()
  @IsOptional()
  automationFlowId?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  targetWebhookIds?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  externalWebhookUrls?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WhatsappFlowWebhookTargetDto)
  @IsOptional()
  webhookTargets?: WhatsappFlowWebhookTargetDto[];
}

export class TestFlowOperationDto {
  @IsString()
  @IsOptional()
  screen?: string;

  @IsString()
  @IsOptional()
  action?: string;

  @IsObject()
  @IsOptional()
  operation?: ExternalFlowOperationConfig;

  @IsObject()
  @IsOptional()
  authConfig?: ExternalFlowAuthConfig;

  @IsString()
  @IsIn(['GET', 'POST', 'PUT', 'PATCH', 'get', 'post', 'put', 'patch'])
  @IsOptional()
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';

  @IsString()
  @IsOptional()
  url?: string;

  @IsString()
  @IsIn(['none', 'bearer', 'api_key', 'basic', 'login_token', 'custom'])
  @IsOptional()
  authType?: ExternalFlowAuthType;

  @IsString()
  @IsOptional()
  authToken?: string;

  @IsString()
  @IsOptional()
  apiKeyHeader?: string;

  @IsString()
  @IsOptional()
  apiKeyValue?: string;

  @IsString()
  @IsOptional()
  basicUsername?: string;

  @IsString()
  @IsOptional()
  basicPassword?: string;

  @IsString()
  @IsOptional()
  loginUrl?: string;

  @IsString()
  @IsIn(['GET', 'POST', 'PUT', 'PATCH', 'get', 'post', 'put', 'patch'])
  @IsOptional()
  loginMethod?: 'GET' | 'POST' | 'PUT' | 'PATCH';

  @IsObject()
  @IsOptional()
  loginHeaders?: Record<string, string>;

  @IsOptional()
  loginBody?: any;

  @IsString()
  @IsOptional()
  loginTokenPath?: string;

  @IsString()
  @IsOptional()
  loginHeaderName?: string;

  @IsString()
  @IsOptional()
  loginTokenPrefix?: string;

  @IsObject()
  @IsOptional()
  headers?: Record<string, string>;

  @IsObject()
  @IsOptional()
  queryParams?: Record<string, string>;

  @IsOptional()
  body?: any;

  @Type(() => Number)
  @IsNumber()
  @Min(500)
  @Max(30000)
  @IsOptional()
  timeoutMs?: number;

  @IsObject()
  @IsOptional()
  responseMapping?: Record<string, any>;

  @IsString()
  @IsOptional()
  nextScreen?: string;

  @IsObject()
  @IsOptional()
  sampleData?: Record<string, any>;

  @IsObject()
  @IsOptional()
  sampleContext?: Record<string, any>;

  @IsObject()
  @IsOptional()
  sampleContact?: Record<string, any>;

  @IsObject()
  @IsOptional()
  sampleVariables?: Record<string, any>;
}

export class DynamicDataExchangeDto {
  @IsString()
  @IsNotEmpty()
  encrypted_aes_key: string;

  @IsString()
  @IsNotEmpty()
  encrypted_flow_data: string;

  @IsString()
  @IsNotEmpty()
  initial_vector: string;
}
