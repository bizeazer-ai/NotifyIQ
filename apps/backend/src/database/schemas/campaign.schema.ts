import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type CampaignDocument = Campaign & Document;

export interface IFlowTransition {
  id?: string;
  conditionType: 'button_click' | 'keyword_contains' | 'regex' | 'any_reply' | 'default';
  matchValue?: string;
  nextStepId?: string | null;
  actionTag?: string;
}

export interface IFlowStepApiCall {
  enabled?: boolean;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  authType?: 'none' | 'bearer' | 'api_key' | 'basic';
  authToken?: string;
  apiKeyHeader?: string;
  apiKeyValue?: string;
  basicUsername?: string;
  basicPassword?: string;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  body?: any;
  responseMapping?: Record<string, string>;
  responseMappings?: Record<string, string>;
  saveResponseAs?: string;
  timeoutMs?: number;
}

export interface ICampaignWebhookTarget {
  id?: string;
  name?: string;
  url: string;
  secret?: string;
  headers?: Record<string, string>;
  events?: string[];
}

export interface ICampaignWhatsappFlowConfig {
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

export interface IFlowStep {
  id: string;
  title: string;
  templateName?: string;
  messageType?: 'template' | 'text';
  messageText?: string;
  languageCode?: string;
  components?: any[];
  variableMappings?: Record<string, any>;
  apiCall?: IFlowStepApiCall;
  transitions: IFlowTransition[];
}

export interface ICampaignFlow {
  startStepId: string;
  steps: IFlowStep[];
  timeoutHours?: number;
  sourceFlowId?: string;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
}

@Schema({ _id: false })
export class FlowTransition {
  @Prop({ type: String, default: null })
  id?: string;

  @Prop({
    type: String,
    enum: ['button_click', 'keyword_contains', 'regex', 'any_reply', 'default'],
    default: 'button_click',
  })
  conditionType: 'button_click' | 'keyword_contains' | 'regex' | 'any_reply' | 'default';

  @Prop({ type: String, default: '' })
  matchValue?: string;

  @Prop({ type: String, default: null })
  nextStepId?: string | null;

  @Prop({ type: String, default: null })
  actionTag?: string;
}

export const FlowTransitionSchema = SchemaFactory.createForClass(FlowTransition);

@Schema({ _id: false })
export class FlowStep {
  @Prop({ required: true, type: String })
  id: string;

  @Prop({ required: true, type: String })
  title: string;

  @Prop({ type: String, default: '' })
  templateName?: string;

  @Prop({ type: String, enum: ['template', 'text'], default: 'template' })
  messageType?: 'template' | 'text';

  @Prop({ type: String, default: '' })
  messageText?: string;

  @Prop({ type: String, default: 'en_US' })
  languageCode?: string;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  components?: any[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  variableMappings?: Record<string, any>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  apiCall?: IFlowStepApiCall;

  @Prop({ type: [FlowTransitionSchema], default: [] })
  transitions: IFlowTransition[];
}

export const FlowStepSchema = SchemaFactory.createForClass(FlowStep);

@Schema({ _id: false })
export class CampaignFlow {
  @Prop({ required: true, type: String })
  startStepId: string;

  @Prop({ type: [FlowStepSchema], default: [] })
  steps: IFlowStep[];

  @Prop({ type: Number, default: 24 })
  timeoutHours?: number;

  @Prop({ type: String, default: null })
  sourceFlowId?: string;

  @Prop({ type: [String], default: [] })
  targetWebhookIds?: string[];

  @Prop({ type: [String], default: [] })
  externalWebhookUrls?: string[];
}

export const CampaignFlowSchema = SchemaFactory.createForClass(CampaignFlow);

@Schema({ timestamps: true })
export class Campaign {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({
    type: String,
    enum: ['broadcast', 'blast', 'template', 'conversational_flow', 'whatsapp_flow'],
    default: 'broadcast',
    index: true,
  })
  campaignMode: 'broadcast' | 'blast' | 'template' | 'conversational_flow' | 'whatsapp_flow';

  @Prop({ type: String, trim: true, default: '' })
  templateName: string;

  @Prop({ type: String, default: 'en_US' })
  languageCode: string;

  @Prop({ type: [String], default: [] })
  contactIds: string[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  components?: any[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  templateParameters?: any;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Flow', default: null, index: true })
  flowId?: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ type: CampaignFlowSchema, default: null })
  flow?: ICampaignFlow;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WhatsappFlow', default: null, index: true })
  whatsappFlowId?: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ type: String, enum: ['interactive', 'template'], default: 'interactive' })
  whatsappFlowDispatchType?: 'interactive' | 'template';

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  whatsappFlowConfig?: ICampaignWhatsappFlowConfig | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  externalContext?: Record<string, any>;

  @Prop({ type: [String], default: [] })
  targetWebhookIds?: string[];

  @Prop({ type: [String], default: [] })
  externalWebhookUrls?: string[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  webhookTargets?: ICampaignWebhookTarget[];

  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: { totalDispatched: 0, totalSuccess: 0, totalFailed: 0 },
  })
  webhookDeliverySummary?: {
    totalDispatched: number;
    totalSuccess: number;
    totalFailed: number;
    lastEvent?: string;
    lastDispatchedAt?: Date;
  };

  @Prop({ type: String, enum: ['dashboard', 'api_key'], default: 'dashboard' })
  triggeredBy?: 'dashboard' | 'api_key';

  @Prop({ type: String, default: null })
  apiKeyId?: string | null;

  @Prop({
    type: String,
    enum: ['draft', 'scheduled', 'processing', 'completed', 'paused', 'failed', 'cancelled'],
    default: 'draft',
    index: true,
  })
  status: 'draft' | 'scheduled' | 'processing' | 'completed' | 'paused' | 'failed' | 'cancelled';

  @Prop({ type: Date, default: null })
  scheduledAt?: Date;

  @Prop({ type: Date, default: null })
  startedAt?: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date;

  @Prop({ type: Number, default: 0 })
  totalTargeted: number;

  @Prop({ type: Number, default: 0 })
  sentCount: number;

  @Prop({ type: Number, default: 0 })
  deliveredCount: number;

  @Prop({ type: Number, default: 0 })
  readCount: number;

  @Prop({ type: Number, default: 0 })
  repliedCount: number;

  @Prop({ type: Number, default: 0 })
  flowCompletedCount: number;

  @Prop({ type: Number, default: 0 })
  failedCount: number;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  metadata?: Record<string, any>;
}

export const CampaignSchema = SchemaFactory.createForClass(Campaign);

CampaignSchema.index({ workspaceId: 1, status: 1 });
CampaignSchema.index({ workspaceId: 1, createdAt: -1 });
