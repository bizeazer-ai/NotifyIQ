import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';
import type { WhatsappFlowWebhookTarget } from './whatsapp-flow.schema.js';

export interface WhatsappFlowWebhookDeliveryRecord {
  event?: string;
  webhookId?: string;
  name?: string;
  url: string;
  status: 'success' | 'failed';
  statusCode?: number | null;
  error?: string | null;
  durationMs?: number;
  at?: Date | string;
}

export type WhatsappFlowDispatchDocument = WhatsappFlowDispatch & Document;

/**
 * Tracks outbound WhatsApp Flow dispatches via an opaque `flowToken`.
 * Because Meta's `nfm_reply` webhook omits `flow_id`, `flowToken` uniquely resolves
 * the tenant workspace, WhatsappFlow schema, contact, and campaign/automation context.
 */
@Schema({ timestamps: true })
export class WhatsappFlowDispatch {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, unique: true, trim: true, index: true })
  flowToken: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WhatsappFlow', default: null, index: true })
  whatsappFlowId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ required: true, trim: true, index: true })
  metaFlowId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Contact', default: null, index: true })
  contactId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ required: true, trim: true })
  contactPhone: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Conversation', default: null })
  conversationId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ type: String, default: null, index: true })
  campaignId: string | null;

  @Prop({ type: String, default: null })
  automationFlowId: string | null;

  @Prop({ type: String, enum: ['interactive', 'template'], default: 'interactive' })
  dispatchType: 'interactive' | 'template';

  @Prop({ type: String, enum: ['sent', 'submitted', 'expired'], default: 'sent', index: true })
  status: 'sent' | 'submitted' | 'expired';

  @Prop({ type: String, default: null })
  waMessageId: string | null;

  @Prop({ type: String, default: null, index: true })
  batchId: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  initialData: Record<string, any>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  externalContext: Record<string, any>;

  @Prop({ type: [String], default: [] })
  targetWebhookIds: string[];

  @Prop({ type: [String], default: [] })
  externalWebhookUrls: string[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  webhookTargets: WhatsappFlowWebhookTarget[];

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  webhookDeliveries: WhatsappFlowWebhookDeliveryRecord[];

  @Prop({ type: Date, default: null })
  submittedAt: Date | null;
}

export const WhatsappFlowDispatchSchema = SchemaFactory.createForClass(WhatsappFlowDispatch);
WhatsappFlowDispatchSchema.index({ workspaceId: 1, flowToken: 1 });
WhatsappFlowDispatchSchema.index({ workspaceId: 1, metaFlowId: 1, createdAt: -1 });

export type WhatsappFlowSubmissionDocument = WhatsappFlowSubmission & Document;

/**
 * Immutable multi-tenant record of parsed `nfm_reply` form submissions from WhatsApp users.
 */
@Schema({ timestamps: true })
export class WhatsappFlowSubmission {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WhatsappFlow', default: null, index: true })
  whatsappFlowId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ type: String, default: null, index: true })
  metaFlowId: string | null;

  @Prop({ required: true, trim: true, index: true })
  flowToken: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Contact', default: null, index: true })
  contactId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ required: true, trim: true })
  contactPhone: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Conversation', default: null })
  conversationId: MongooseSchema.Types.ObjectId | string | null;

  @Prop({ type: String, default: null, index: true })
  campaignId: string | null;

  @Prop({ type: String, default: null })
  automationFlowId: string | null;

  @Prop({ required: true, trim: true })
  waMessageId: string;

  /** Parsed key-value form responses from nfm_reply.response_json (excluding flow_token) */
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  responses: Record<string, any>;

  @Prop({ type: String, default: '' })
  rawResponseJson: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  initialData: Record<string, any>;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  externalContext: Record<string, any>;

  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  webhookDeliveries: WhatsappFlowWebhookDeliveryRecord[];

  @Prop({ type: Date, default: Date.now })
  submittedAt: Date;
}

export const WhatsappFlowSubmissionSchema = SchemaFactory.createForClass(WhatsappFlowSubmission);
WhatsappFlowSubmissionSchema.index({ workspaceId: 1, createdAt: -1 });
WhatsappFlowSubmissionSchema.index({ workspaceId: 1, waMessageId: 1 }, { unique: true });

