import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type WorkspaceDocument = Workspace & Document;

@Schema({ timestamps: true, versionKey: false, optimisticConcurrency: false })
export class Workspace {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, unique: true, lowercase: true, trim: true, index: true })
  slug: string;

  @Prop({ required: true, enum: ['standard', 'agency', 'child'], default: 'standard' })
  type: string;

  @Prop({ required: true, enum: ['free', 'growth', 'enterprise'], default: 'free' })
  plan: string;

  @Prop({ default: true })
  active: boolean;

  @Prop({ required: true, uppercase: true, trim: true, match: /^[A-Z]{3}$/, default: 'INR' })
  currency: string;

  // Subscription Lifecycle & Gateway Identifiers
  @Prop({
    required: true,
    enum: ['active', 'past_due', 'canceled', 'canceling', 'trialing', 'unpaid', 'inactive'],
    default: 'inactive',
  })
  subscriptionStatus: string;

  @Prop({ type: Date, default: null })
  currentPeriodStart: Date | null;

  @Prop({ type: Date, default: null })
  currentPeriodEnd: Date | null;

  @Prop({ default: false })
  cancelAtPeriodEnd: boolean;

  @Prop({ type: String, default: null })
  stripeCustomerId: string | null;

  @Prop({ type: String, default: null })
  stripeSubscriptionId: string | null;

  @Prop({ type: String, default: null })
  razorpayCustomerId: string | null;

  @Prop({ type: String, default: null })
  razorpaySubscriptionId: string | null;

  // Billing Details & Tax Address
  @Prop({
    type: {
      companyName: { type: String, default: '' },
      taxId: { type: String, default: '' }, // GSTIN / VAT / Tax ID
      billingEmail: { type: String, default: '' },
      phone: { type: String, default: '' },
      addressLine1: { type: String, default: '' },
      addressLine2: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      postalCode: { type: String, default: '' },
      country: { type: String, default: 'India' },
    },
    default: {
      companyName: '',
      taxId: '',
      billingEmail: '',
      phone: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'India',
    },
  })
  billingDetails: {
    companyName: string;
    taxId: string;
    billingEmail: string;
    phone: string;
    addressLine1: string;
    addressLine2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };

  // Saved Payment Methods
  @Prop({
    type: [
      {
        id: { type: String, required: true },
        gateway: { type: String, enum: ['stripe', 'razorpay', 'local'], default: 'local' },
        type: { type: String, enum: ['card', 'upi', 'bank_transfer'], default: 'card' },
        brand: { type: String, default: 'Visa' },
        last4: { type: String, default: '' },
        expiryMonth: { type: String, default: '' },
        expiryYear: { type: String, default: '' },
        upiId: { type: String, default: '' },
        holderName: { type: String, default: '' },
        stripePaymentMethodId: { type: String, default: null },
        stripeSetupIntentId: { type: String, default: null },
        razorpayTokenId: { type: String, default: null },
        razorpayCustomerId: { type: String, default: null },
        tokenStatus: { type: String, enum: ['active', 'initiated', 'failed'], default: 'active' },
        isDefault: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    default: [],
  })
  paymentMethods: Array<{
    id: string;
    gateway?: 'stripe' | 'razorpay' | 'local';
    type: 'card' | 'upi' | 'bank_transfer';
    brand?: string;
    last4?: string;
    expiryMonth?: string;
    expiryYear?: string;
    upiId?: string;
    holderName?: string;
    stripePaymentMethodId?: string;
    stripeSetupIntentId?: string;
    razorpayTokenId?: string;
    razorpayCustomerId?: string;
    tokenStatus?: 'active' | 'initiated' | 'failed';
    isDefault: boolean;
    createdAt?: Date;
  }>;

  // WABA configuration (Encrypted access tokens & webhook secrets)
  @Prop({
    type: {
      accessToken: { type: String, default: null }, // AES-256-GCM format
      phoneNumberId: { type: String, default: null },
      businessAccountId: { type: String, default: null },
      webhookSecret: { type: String, default: null }, // AES-256-GCM format
      qualityRating: { type: String, default: 'GREEN' },
      messagingLimit: { type: String, default: '10K' },
      flowPublicKey: { type: String, default: null }, // RSA-2048 SPKI PEM for Dynamic Flows
      flowPrivateKey: { type: String, default: null }, // AES-256-GCM encrypted RSA-2048 PKCS8 PEM
      flowPublicKeyUploadedAt: { type: Date, default: null },
    },
    default: null,
  })
  waba: {
    accessToken?: string;
    phoneNumberId?: string;
    businessAccountId?: string;
    webhookSecret?: string;
    qualityRating?: string;
    messagingLimit?: string;
    flowPublicKey?: string | null;
    flowPrivateKey?: string | null;
    flowPublicKeyUploadedAt?: Date | null;
  } | null;

  // White-label settings
  @Prop({
    type: {
      parentAgencyId: { type: MongooseSchema.Types.ObjectId, ref: 'Workspace', default: null },
      customDomain: { type: String, default: null, trim: true, lowercase: true },
      cnameTarget: { type: String, default: 'console.notifyiq.app' },
      domainStatus: { type: String, enum: ['unconfigured', 'pending', 'verified', 'failed'], default: 'unconfigured' },
      domainVerifiedAt: { type: Date, default: null },
      brandName: { type: String, default: null },
      logoUrl: { type: String, default: null },
      faviconUrl: { type: String, default: null },
      brandColor: { type: String, default: null },
      accentColor: { type: String, default: null },
      themeMode: { type: String, enum: ['light', 'dark', 'system'], default: 'light' },
      customCss: { type: String, default: null },
      supportUrl: { type: String, default: null },
      copyrightText: { type: String, default: null },
    },
    default: null,
  })
  whitelabel: {
    parentAgencyId?: string | MongooseSchema.Types.ObjectId;
    customDomain?: string;
    cnameTarget?: string;
    domainStatus?: 'unconfigured' | 'pending' | 'verified' | 'failed';
    domainVerifiedAt?: Date | null;
    brandName?: string;
    logoUrl?: string;
    faviconUrl?: string;
    brandColor?: string;
    accentColor?: string;
    themeMode?: 'light' | 'dark' | 'system';
    customCss?: string;
    supportUrl?: string;
    copyrightText?: string;
  } | null;

  // Compliance settings (DPDP / GDPR)
  @Prop({
    type: {
      retentionPeriodDays: { type: Number, default: 2555 }, // Default 7 years (2555 days) for legal audit trail
      consentRequired: { type: Boolean, default: true },
      dataErasureRequested: { type: Boolean, default: false },
    },
    default: {
      retentionPeriodDays: 2555,
      consentRequired: true,
      dataErasureRequested: false,
    },
  })
  compliance: {
    retentionPeriodDays: number;
    consentRequired: boolean;
    dataErasureRequested: boolean;
  };

  // AI service configs
  @Prop({
    type: {
      sentimentAnalysisEnabled: { type: Boolean, default: true },
      replySuggestionsEnabled: { type: Boolean, default: true },
      voiceTranscriptionEnabled: { type: Boolean, default: true },
    },
    default: {
      sentimentAnalysisEnabled: true,
      replySuggestionsEnabled: true,
      voiceTranscriptionEnabled: true,
    },
  })
  aiSettings: {
    sentimentAnalysisEnabled: boolean;
    replySuggestionsEnabled: boolean;
    voiceTranscriptionEnabled: boolean;
  };

  /** Atomic monthly AI token counter and cycle stamp */
  @Prop({
    type: {
      currentCycleMonth: { type: String, default: null }, // e.g. "2026-11"
      monthlyTokensUsed: { type: Number, default: 0 },
      monthlyCostUsd: { type: Number, default: 0 },
    },
    default: {
      currentCycleMonth: null,
      monthlyTokensUsed: 0,
      monthlyCostUsd: 0,
    },
  })
  aiUsageCycle: {
    currentCycleMonth: string | null;
    monthlyTokensUsed: number;
    monthlyCostUsd: number;
  };

  // Portal Auto-Reply & Bot Agent Control Center
  @Prop({
    type: {
      enabled: { type: Boolean, default: false },
      systemPrompt: {
        type: String,
        default: 'You are NotifyIQ AI assistant. Answer customer questions concisely and politely using only the provided knowledge base context.',
      },
      confidenceThreshold: { type: Number, default: 0.70 },
      fallbackToHuman: { type: Boolean, default: true },
      outOfHoursOnly: { type: Boolean, default: false },
      operatingHours: {
        enabled: { type: Boolean, default: false },
        timezone: { type: String, default: 'Asia/Kolkata' },
        workDays: { type: [Number], default: [1, 2, 3, 4, 5] },
        startTime: { type: String, default: '09:00' },
        endTime: { type: String, default: '18:00' },
      },
      outOfHoursMessage: {
        type: String,
        default: 'Thank you for reaching out! Our support team is currently offline. We will respond during business hours.',
      },
    },
    default: {
      enabled: false,
      systemPrompt: 'You are NotifyIQ AI assistant. Answer customer questions concisely and politely using only the provided knowledge base context.',
      confidenceThreshold: 0.70,
      fallbackToHuman: true,
      outOfHoursOnly: false,
      operatingHours: {
        enabled: false,
        timezone: 'Asia/Kolkata',
        workDays: [1, 2, 3, 4, 5],
        startTime: '09:00',
        endTime: '18:00',
      },
      outOfHoursMessage: 'Thank you for reaching out! Our support team is currently offline. We will respond during business hours.',
    },
  })
  autoReplySettings: {
    enabled: boolean;
    systemPrompt: string;
    confidenceThreshold: number;
    fallbackToHuman: boolean;
    outOfHoursOnly: boolean;
    operatingHours: {
      enabled: boolean;
      timezone: string;
      workDays: number[];
      startTime: string;
      endTime: string;
    };
    outOfHoursMessage: string;
  };

  @Prop({ type: String, default: null })
  referralSource: string | null;

  /** Predefined business category tags for lead extraction & broadcast filtering */
  @Prop({ type: [String], default: ['Wholesale', 'Retail', 'Inquiry', 'Support', 'General'] })
  categories: string[];

  /** Authoritative committed object storage usage in bytes (R2 Knowledge Base + Media) */
  @Prop({ type: Number, default: 0, min: 0 })
  storageUsedBytes: number;

  /** In-flight reserved bytes for concurrent upload quota lock */
  @Prop({ type: Number, default: 0, min: 0 })
  storageReservedBytes: number;

  /** Optional SuperAdmin per-workspace storage limit override in bytes */
  @Prop({ type: Number, default: null })
  storageLimitOverrideBytes: number | null;
}

export const WorkspaceSchema = SchemaFactory.createForClass(Workspace);

WorkspaceSchema.index({ 'waba.phoneNumberId': 1 }, { sparse: true });
WorkspaceSchema.index({ 'waba.businessAccountId': 1 }, { sparse: true });
WorkspaceSchema.index({ 'whitelabel.customDomain': 1 }, { sparse: true });
