import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type CampaignFlowSessionDocument = CampaignFlowSession & Document;

export interface ICollectedAnswer {
  stepId: string;
  questionSnippet: string;
  answer: string;
  answeredAt: Date;
}

export interface IStepHistoryItem {
  stepId: string;
  templateName: string;
  wamid?: string;
  sentAt: Date;
  answeredAt?: Date;
  answerGiven?: string;
}

@Schema({ _id: false })
export class StepHistoryItem {
  @Prop({ required: true, type: String })
  stepId: string;

  @Prop({ required: true, type: String })
  templateName: string;

  @Prop({ type: String, default: null })
  wamid?: string;

  @Prop({ type: Date, default: Date.now })
  sentAt: Date;

  @Prop({ type: Date, default: null })
  answeredAt?: Date;

  @Prop({ type: String, default: null })
  answerGiven?: string;
}

export const StepHistoryItemSchema = SchemaFactory.createForClass(StepHistoryItem);

export interface ISessionWebhookDelivery {
  event: string;
  target: string;
  webhookId?: string;
  status: 'success' | 'failed';
  statusCode?: number | null;
  error?: string | null;
  at: Date;
}

@Schema({ timestamps: true })
export class CampaignFlowSession {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Campaign', index: true })
  campaignId: MongooseSchema.Types.ObjectId | string;

  @Prop({ type: String, default: null, index: true })
  flowId?: string;

  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, type: String, index: true, trim: true })
  contactPhone: string;

  @Prop({ type: String, trim: true, default: null })
  contactName?: string;

  @Prop({ required: true, type: String })
  currentStepId: string;

  @Prop({
    required: true,
    type: String,
    enum: ['active', 'completed', 'timed_out', 'cancelled'],
    default: 'active',
    index: true,
  })
  status: 'active' | 'completed' | 'timed_out' | 'cancelled';

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  collectedAnswers: Record<string, ICollectedAnswer>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  externalContext?: Record<string, any>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  apiContext?: Record<string, any>;

  @Prop({ type: [StepHistoryItemSchema], default: [] })
  stepHistory: IStepHistoryItem[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  webhookDeliveries?: ISessionWebhookDelivery[];

  @Prop({ type: Date, default: Date.now })
  lastActivityAt: Date;

  @Prop({ type: Date, required: true, index: { expires: 0 } })
  expiresAt: Date;
}

export const CampaignFlowSessionSchema = SchemaFactory.createForClass(CampaignFlowSession);

CampaignFlowSessionSchema.index({ workspaceId: 1, contactPhone: 1, status: 1 });
CampaignFlowSessionSchema.index({ campaignId: 1, status: 1 });
