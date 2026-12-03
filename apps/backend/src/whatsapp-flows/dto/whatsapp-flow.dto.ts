import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsArray,
  IsBoolean,
  IsObject,
  IsIn,
} from 'class-validator';
import { WHATSAPP_FLOW_CATEGORIES } from '../../database/schemas/whatsapp-flow.schema.js';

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
  dynamicConfig?: {
    externalDataUrl?: string | null;
    screenData?: Record<string, any>;
    nextScreenMap?: Record<string, string>;
  };

  @IsObject()
  @IsOptional()
  followUpConfig?: {
    confirmationMessage?: string | null;
    leadStatusOnSubmit?: string;
    leadCategory?: string | null;
    tagsToAdd?: string[];
    triggerAutomationFlowId?: string | null;
  };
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
  dynamicConfig?: {
    externalDataUrl?: string | null;
    screenData?: Record<string, any>;
    nextScreenMap?: Record<string, string>;
  };

  @IsObject()
  @IsOptional()
  followUpConfig?: {
    confirmationMessage?: string | null;
    leadStatusOnSubmit?: string;
    leadCategory?: string | null;
    tagsToAdd?: string[];
    triggerAutomationFlowId?: string | null;
  };
}

export class SendWhatsappFlowDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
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

