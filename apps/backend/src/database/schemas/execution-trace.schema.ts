import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type ExecutionTraceDocument = ExecutionTrace & Document;

export const TRACE_CATEGORIES = [
  'inbound_message',
  'outbound_message',
  'webhook_inbound',
  'webhook_outbound',
  'flow_execution',
  'whatsapp_flow',
  'campaign',
  'ai_operation',
  'error_retry',
  'system',
] as const;

export type TraceCategory = (typeof TRACE_CATEGORIES)[number];

export const TRACE_STATUSES = ['running', 'success', 'partial', 'failed', 'skipped'] as const;
export type TraceStatus = (typeof TRACE_STATUSES)[number];

export const STEP_STATUSES = ['running', 'success', 'failed', 'skipped', 'warning'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export interface ExecutionStepError {
  message: string;
  code?: string | number | null;
  stack?: string | null;
  details?: any;
}

@Schema({ _id: false })
export class ExecutionStep {
  @Prop({ required: true })
  stepIndex: number;

  @Prop({ required: true })
  stepId: string;

  @Prop({ type: String, default: null })
  parentStepId?: string | null;

  @Prop({ required: true, trim: true })
  stage: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  component: string;

  @Prop({ required: true, type: String, enum: STEP_STATUSES, default: 'success' })
  status: StepStatus;

  @Prop({ type: Date, required: true, default: Date.now })
  startedAt: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ type: Number, default: null })
  durationMs?: number | null;

  @Prop({ type: String, default: null })
  summary?: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  input?: any;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  output?: any;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  metadata?: Record<string, any> | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  error?: ExecutionStepError | null;
}

export const ExecutionStepSchema = SchemaFactory.createForClass(ExecutionStep);

@Schema({ timestamps: true, collection: 'execution_traces' })
export class ExecutionTrace {
  @Prop({ required: true, unique: true, index: true })
  traceId: string;

  @Prop({ type: String, default: null, index: true })
  correlationId?: string | null;

  @Prop({ type: String, default: null, index: true })
  workspaceId?: string | null;

  @Prop({ type: String, default: null })
  workspaceName?: string | null;

  @Prop({ required: true, type: String, enum: TRACE_CATEGORIES, default: 'system', index: true })
  category: TraceCategory;

  @Prop({ required: true, trim: true, index: true })
  operation: string;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ required: true, type: String, enum: TRACE_STATUSES, default: 'running', index: true })
  status: TraceStatus;

  @Prop({ type: String, default: null })
  source?: string | null;

  @Prop({ type: String, default: null, index: true })
  actorPhone?: string | null;

  @Prop({ type: String, default: null, index: true })
  messageId?: string | null;

  @Prop({ type: String, default: null, index: true })
  waMessageId?: string | null;

  @Prop({ type: String, default: null, index: true })
  conversationId?: string | null;

  @Prop({ type: String, default: null })
  flowId?: string | null;

  @Prop({ type: String, default: null })
  campaignId?: string | null;

  @Prop({ type: String, default: null })
  httpMethod?: string | null;

  @Prop({ type: String, default: null })
  endpoint?: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  requestPayload?: any;

  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  responsePayload?: any;

  @Prop({ type: String, default: null })
  errorMessage?: string | null;

  @Prop({ type: [String], default: [], index: true })
  tags: string[];

  @Prop({ type: Date, required: true, default: Date.now, index: true })
  startedAt: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ type: Number, default: null })
  durationMs?: number | null;

  @Prop({ type: Number, default: 0 })
  stepCount: number;

  @Prop({ type: [ExecutionStepSchema], default: [] })
  steps: ExecutionStep[];
}

export const ExecutionTraceSchema = SchemaFactory.createForClass(ExecutionTrace);

ExecutionTraceSchema.index({ startedAt: -1 });
ExecutionTraceSchema.index({ workspaceId: 1, startedAt: -1 });
ExecutionTraceSchema.index({ category: 1, startedAt: -1 });
ExecutionTraceSchema.index({ status: 1, startedAt: -1 });
ExecutionTraceSchema.index({ actorPhone: 1, startedAt: -1 });
// Automatic 14-day retention for execution debug traces
ExecutionTraceSchema.index({ createdAt: 1 }, { expireAfterSeconds: 1209600 });
