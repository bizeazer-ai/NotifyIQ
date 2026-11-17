import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type SubscriptionPlanDocument = SubscriptionPlan & Document;

@Schema({ _id: false })
export class PlanFeatures {
  @Prop({ default: false })
  broadcasting: boolean;

  @Prop({ default: false })
  autoReply: boolean;

  @Prop({ default: false })
  leadsTracker: boolean;

  @Prop({ default: false })
  outboundWebhooks: boolean;

  @Prop({ default: false })
  apiKeys: boolean;

  @Prop({ default: false })
  aiFeatures: boolean;

  @Prop({ default: false })
  customBranding: boolean;
}

export const PlanFeaturesSchema = SchemaFactory.createForClass(PlanFeatures);

@Schema({ timestamps: true, versionKey: false })
export class SubscriptionPlan {
  @Prop({ required: true, unique: true, lowercase: true, trim: true, index: true })
  planId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ default: '' })
  description: string;

  @Prop({ required: true, default: 0 })
  priceMonthlyInr: number;

  @Prop({ required: true, default: 0 })
  priceMonthlyUsd: number;

  @Prop({ required: true, default: 0 })
  priceYearlyInr: number;

  @Prop({ required: true, default: 0 })
  priceYearlyUsd: number;

  @Prop({ required: true, default: 0 })
  aiMonthlyTokenLimit: number;

  @Prop({ required: true, default: 0 })
  aiMonthlySpendCapUsd: number;

  @Prop({ type: PlanFeaturesSchema, required: true, default: () => ({}) })
  features: PlanFeatures;

  @Prop({ required: true, default: 100 })
  maxContacts: number;

  @Prop({ required: true, default: 0 })
  maxCampaignsMonthly: number;

  @Prop({ default: true, index: true })
  isActive: boolean;

  @Prop({ default: true, index: true })
  isPublic: boolean;
}

export const SubscriptionPlanSchema = SchemaFactory.createForClass(SubscriptionPlan);

SubscriptionPlanSchema.index({ planId: 1 }, { unique: true });
SubscriptionPlanSchema.index({ isActive: 1, isPublic: 1 });
