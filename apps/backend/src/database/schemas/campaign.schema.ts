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

export interface IFlowStep {
  id: string;
  title: string;
  templateName: string;
  languageCode?: string;
  components?: any[];
  variableMappings?: Record<string, any>;
  transitions: IFlowTransition[];
}

export interface ICampaignFlow {
  startStepId: string;
  steps: IFlowStep[];
  timeoutHours?: number;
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

  @Prop({ required: true, type: String })
  templateName: string;

  @Prop({ type: String, default: 'en_US' })
  languageCode?: string;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  components?: any[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  variableMappings?: Record<string, any>;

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
    enum: ['broadcast', 'blast', 'conversational_flow'],
    default: 'broadcast',
    index: true,
  })
  campaignMode: 'broadcast' | 'blast' | 'conversational_flow';

  @Prop({ required: true, trim: true })
  templateName: string;

  @Prop({ type: String, default: 'en_US' })
  languageCode: string;

  @Prop({ type: [String], default: [] })
  contactIds: string[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  components?: any[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  templateParameters?: any;

  @Prop({ type: CampaignFlowSchema, default: null })
  flow?: ICampaignFlow;

  @Prop({
    type: String,
    enum: ['draft', 'scheduled', 'processing', 'completed', 'paused', 'failed'],
    default: 'draft',
    index: true,
  })
  status: 'draft' | 'scheduled' | 'processing' | 'completed' | 'paused' | 'failed';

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
