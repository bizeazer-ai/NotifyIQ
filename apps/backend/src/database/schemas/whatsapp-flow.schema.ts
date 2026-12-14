import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type WhatsappFlowDocument = WhatsappFlow & Document;

export const WHATSAPP_FLOW_CATEGORIES = [
  'SIGN_UP',
  'SIGN_IN',
  'APPOINTMENT_BOOKING',
  'LEAD_GENERATION',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'OTHER',
] as const;

export type WhatsappFlowCategory = (typeof WHATSAPP_FLOW_CATEGORIES)[number];

export const WHATSAPP_FLOW_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'DEPRECATED',
  'BLOCKED',
  'THROTTLED',
] as const;

export type WhatsappFlowStatus = (typeof WHATSAPP_FLOW_STATUSES)[number];

export type ExternalFlowAuthType =
  | 'none'
  | 'bearer'
  | 'api_key'
  | 'basic'
  | 'login_token'
  | 'custom';

export interface WhatsappFlowWebhookTarget {
  id?: string;
  name?: string;
  url?: string;
  secret?: string;
  headers?: Record<string, string>;
  events?: string[];
}

export interface ExternalFlowAuthConfig {
  authType?: ExternalFlowAuthType;
  authToken?: string;
  apiKeyHeader?: string;
  apiKeyValue?: string;
  basicUsername?: string;
  basicPassword?: string;
  loginUrl?: string;
  loginMethod?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  loginHeaders?: Record<string, string>;
  loginBody?: any;
  loginTokenPath?: string;
  loginHeaderName?: string;
  loginTokenPrefix?: string;
  headers?: Record<string, string>;
}

export interface ExternalFlowOperationConfig extends ExternalFlowAuthConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  queryParams?: Record<string, string>;
  body?: any;
  timeoutMs?: number;
  responseMapping?: Record<string, any>;
  nextScreen?: string;
  errorScreen?: string;
  staticData?: Record<string, any>;
  mergeInputData?: boolean;
}

export interface WhatsappFlowDynamicConfig {
  externalDataUrl?: string | null;
  screenData?: Record<string, any>;
  nextScreenMap?: Record<string, string>;
  authConfig?: ExternalFlowAuthConfig;
  operations?: Record<string, ExternalFlowOperationConfig>;
}

export interface WhatsappFlowFollowUpConfig {
  confirmationMessage?: string | null;
  leadStatusOnSubmit?: string;
  leadCategory?: string | null;
  tagsToAdd?: string[];
  triggerAutomationFlowId?: string | null;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
  webhookTargets?: WhatsappFlowWebhookTarget[];
}

@Schema({ timestamps: true })
export class WhatsappFlow {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  /** Meta Graph API Flow ID returned by POST /{WABA_ID}/flows */
  @Prop({ required: true, trim: true, index: true })
  metaFlowId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ type: [String], default: ['LEAD_GENERATION'] })
  categories: string[];

  @Prop({ type: String, enum: WHATSAPP_FLOW_STATUSES, default: 'DRAFT', index: true })
  status: WhatsappFlowStatus;

  /** Serialized Meta Flow JSON definition (version 5.0 / 6.0) */
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  flowJson: Record<string, any>;

  @Prop({ type: String, default: '6.0' })
  jsonVersion: string;

  /** Validation diagnostics returned by Meta POST /{FLOW_ID}/assets */
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  validationErrors: any[];

  @Prop({ type: String, default: null })
  previewUrl: string | null;

  @Prop({ type: Date, default: null })
  previewExpiresAt: Date | null;

  /** True when Flow uses data_exchange actions & endpoint_uri */
  @Prop({ type: Boolean, default: false })
  isDynamic: boolean;

  @Prop({ type: String, default: null })
  endpointUri: string | null;

  /** Screen handlers, authenticated external API operations & live webhook bridge config for Dynamic Flows */
  @Prop({
    type: {
      externalDataUrl: { type: String, default: null },
      screenData: { type: MongooseSchema.Types.Mixed, default: {} },
      nextScreenMap: { type: MongooseSchema.Types.Mixed, default: {} },
      authConfig: { type: MongooseSchema.Types.Mixed, default: {} },
      operations: { type: MongooseSchema.Types.Mixed, default: {} },
    },
    default: {
      externalDataUrl: null,
      screenData: {},
      nextScreenMap: {},
      authConfig: {},
      operations: {},
    },
  })
  dynamicConfig: WhatsappFlowDynamicConfig;

  @Prop({ type: String, default: null })
  clonedFromMetaFlowId: string | null;

  /** Automation, CRM & multi-app webhook routing rules triggered on nfm_reply */
  @Prop({
    type: {
      confirmationMessage: { type: String, default: null },
      leadStatusOnSubmit: { type: String, default: 'qualified' },
      leadCategory: { type: String, default: null },
      tagsToAdd: { type: [String], default: [] },
      triggerAutomationFlowId: { type: String, default: null },
      targetWebhookIds: { type: [String], default: [] },
      externalWebhookUrls: { type: [String], default: [] },
      webhookTargets: { type: [MongooseSchema.Types.Mixed], default: [] },
    },
    default: {
      confirmationMessage: null,
      leadStatusOnSubmit: 'qualified',
      leadCategory: null,
      tagsToAdd: [],
      triggerAutomationFlowId: null,
      targetWebhookIds: [],
      externalWebhookUrls: [],
      webhookTargets: [],
    },
  })
  followUpConfig: WhatsappFlowFollowUpConfig;
}

export const WhatsappFlowSchema = SchemaFactory.createForClass(WhatsappFlow);

WhatsappFlowSchema.index({ workspaceId: 1, metaFlowId: 1 }, { unique: true });
WhatsappFlowSchema.index({ workspaceId: 1, status: 1 });

