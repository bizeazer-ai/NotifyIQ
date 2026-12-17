import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type SubscriptionPlanDocument = SubscriptionPlan & Document;

export interface CurrencyPriceEntry {
  monthly: number;
  yearly: number;
}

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

  /**
   * Dynamic multi-currency pricing keyed by uppercase ISO-4217 code
   * e.g. { INR: { monthly: 3999, yearly: 38390 }, USD: { monthly: 49, yearly: 470 }, EUR: { monthly: 45, yearly: 430 } }
   */
  @Prop({ type: MongooseSchema.Types.Mixed, required: true, default: () => ({}) })
  currencyPricing: Record<string, CurrencyPriceEntry>;

  @Prop({ required: true, default: 0 })
  aiMonthlyTokenLimit: number;

  @Prop({ required: true, default: 0 })
  aiMonthlySpendCapUsd: number;

  @Prop({ type: PlanFeaturesSchema, required: true, default: () => ({}) })
  features: PlanFeatures;

  /**
   * Dynamic database-driven feature entitlements keyed by lowercase snake_case feature keys
   * matching PlatformFeature.key (e.g. { broadcasting: true, custom_ai_voice: true }).
   */
  @Prop({ type: MongooseSchema.Types.Mixed, required: true, default: () => ({}) })
  entitlements: Record<string, boolean>;

  @Prop({ required: true, default: 100 })
  maxContacts: number;

  @Prop({ required: true, default: 0 })
  maxCampaignsMonthly: number;

  /** Maximum object storage quota in bytes for workspaces on this plan */
  @Prop({ required: true, default: 100 * 1024 * 1024, min: 0 })
  storageLimitBytes: number;

  @Prop({ default: true, index: true })
  isActive: boolean;

  @Prop({ default: true, index: true })
  isPublic: boolean;
}

export const SubscriptionPlanSchema = SchemaFactory.createForClass(SubscriptionPlan);

SubscriptionPlanSchema.index({ planId: 1 }, { unique: true });
SubscriptionPlanSchema.index({ isActive: 1, isPublic: 1 });
