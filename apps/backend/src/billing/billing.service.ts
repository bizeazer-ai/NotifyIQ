import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import { env } from '@notifyiq/config';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { Message, MessageDocument } from '../database/schemas/message.schema.js';
import { SubscriptionPlan, SubscriptionPlanDocument } from '../database/schemas/subscription-plan.schema.js';
import { Coupon, CouponDocument } from '../database/schemas/coupon.schema.js';
import { Invoice, InvoiceDocument, InvoiceCounter, InvoiceCounterDocument } from '../database/schemas/invoice.schema.js';
import { StripeClientService } from '../common/services/stripe-client.service.js';
import {
  normalizeCurrency,
  toMinorUnits,
  fromMinorUnits,
  isIndianTaxJurisdiction,
  isRazorpayCurrencySupported,
  formatCurrencyAmount,
} from '../common/utils/currency.util.js';

export const PLAN_TIER_RANK: Record<string, number> = {
  free: 0,
  starter: 1,
  growth: 2,
  enterprise: 3,
};

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @Optional() @InjectModel(SubscriptionPlan.name) private readonly planModel?: Model<SubscriptionPlanDocument>,
    @Optional() @InjectModel(Coupon.name) private readonly couponModel?: Model<CouponDocument>,
    @Optional() @InjectModel(Invoice.name) private readonly invoiceModel?: Model<InvoiceDocument>,
    @Optional() @InjectModel(InvoiceCounter.name) private readonly invoiceCounterModel?: Model<InvoiceCounterDocument>,
    @Optional() private readonly stripeClientService?: StripeClientService,
  ) {}

  async getPublicPlans(): Promise<SubscriptionPlanDocument[]> {
    if (this.planModel) {
      return this.planModel
        .find({ isActive: true, isPublic: true })
        .sort({ priceMonthlyInr: 1 })
        .exec();
    }
    return [] as any;
  }

  /**
   * Strictly resolves admin-configured pricing for a plan in the workspace's ISO-4217 currency.
   * ZERO silent fallbacks: throws NotFoundException if plan is missing, or BadRequestException
   * if the plan is inactive or if Admin has not configured pricing for the requested currency.
   */
  async resolvePlanPrice(
    planId: string,
    currency: string,
    billingCycle: 'monthly' | 'yearly' = 'monthly',
  ): Promise<{
    plan: SubscriptionPlanDocument;
    currency: string;
    billingCycle: 'monthly' | 'yearly';
    amount: number;
  }> {
    const normalizedPlanId = (planId || '').trim().toLowerCase();
    if (!normalizedPlanId) {
      throw new BadRequestException('Subscription plan ID is required.');
    }
    const normalizedCurrency = normalizeCurrency(currency);

    if (!this.planModel) {
      throw new ServiceUnavailableException(
        'Subscription plan catalog is unavailable. Cannot resolve pricing.',
      );
    }

    const plan = await this.planModel.findOne({ planId: normalizedPlanId }).exec();
    if (!plan) {
      throw new NotFoundException(`Subscription plan '${normalizedPlanId}' not found.`);
    }
    if (plan.isActive === false) {
      throw new BadRequestException(`Subscription plan '${normalizedPlanId}' is currently inactive.`);
    }

    const dynamicEntry = plan.currencyPricing?.[normalizedCurrency];
    if (dynamicEntry !== undefined && dynamicEntry !== null) {
      const price = billingCycle === 'yearly' ? dynamicEntry.yearly : dynamicEntry.monthly;
      if (price !== undefined && price !== null && Number.isFinite(Number(price)) && Number(price) >= 0) {
        return {
          plan,
          currency: normalizedCurrency,
          billingCycle,
          amount: Number(price),
        };
      }
    }

    // Legacy compatibility only for unmigrated plan docs that have not populated currencyPricing yet
    const hasDynamicMap = Boolean(plan.currencyPricing && Object.keys(plan.currencyPricing).length > 0);
    if (!hasDynamicMap) {
      if (normalizedCurrency === 'INR') {
        const legacyPrice = billingCycle === 'yearly' ? plan.priceYearlyInr : plan.priceMonthlyInr;
        if (legacyPrice !== undefined && legacyPrice !== null && Number.isFinite(Number(legacyPrice)) && Number(legacyPrice) >= 0) {
          return { plan, currency: 'INR', billingCycle, amount: Number(legacyPrice) };
        }
      } else if (normalizedCurrency === 'USD') {
        const legacyPrice = billingCycle === 'yearly' ? plan.priceYearlyUsd : plan.priceMonthlyUsd;
        if (legacyPrice !== undefined && legacyPrice !== null && Number.isFinite(Number(legacyPrice)) && Number(legacyPrice) >= 0) {
          return { plan, currency: 'USD', billingCycle, amount: Number(legacyPrice) };
        }
      }
    }

    throw new BadRequestException(
      `Pricing for plan '${normalizedPlanId}' is not configured for currency '${normalizedCurrency}'. Please contact support or select a supported workspace currency.`,
    );
  }

  /**
   * Retrieves plan pricing metadata strictly from the database (zero hardcoded price fallbacks).
   */
  async getPlanPricing(planId: string): Promise<{
    priceMonthlyInr: number;
    priceMonthlyUsd: number;
    priceYearlyInr: number;
    priceYearlyUsd: number;
    currencyPricing: Record<string, { monthly: number; yearly: number }>;
  }> {
    if (!this.planModel) {
      throw new ServiceUnavailableException('Subscription plan catalog is unavailable.');
    }
    const normalizedPlanId = (planId || '').trim().toLowerCase();
    const plan = await this.planModel.findOne({ planId: normalizedPlanId }).exec();
    if (!plan) {
      throw new NotFoundException(`Subscription plan '${normalizedPlanId}' not found.`);
    }
    if (plan.isActive === false) {
      throw new BadRequestException(`Subscription plan '${normalizedPlanId}' is currently inactive.`);
    }
    return {
      priceMonthlyInr: plan.currencyPricing?.INR?.monthly ?? plan.priceMonthlyInr,
      priceMonthlyUsd: plan.currencyPricing?.USD?.monthly ?? plan.priceMonthlyUsd,
      priceYearlyInr: plan.currencyPricing?.INR?.yearly ?? plan.priceYearlyInr,
      priceYearlyUsd: plan.currencyPricing?.USD?.yearly ?? plan.priceYearlyUsd,
      currencyPricing: plan.currencyPricing || {},
    };
  }

  /**
   * Computes GST breakdown driven strictly by buyer tax jurisdiction (workspace.billingDetails.country),
   * never by payment gateway selection.
   */
  calculateTaxBreakdown(
    taxableBase: number,
    currency: string,
    workspace: WorkspaceDocument,
  ): {
    isDomesticIndia: boolean;
    gstRate: string;
    gstAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalAmount: number;
  } {
    const code = normalizeCurrency(currency);
    const isDomesticIndia = isIndianTaxJurisdiction(workspace.billingDetails?.country, code);
    if (!isDomesticIndia) {
      return {
        isDomesticIndia: false,
        gstRate: '0%',
        gstAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        totalAmount: taxableBase,
      };
    }

    // Section 170 CGST Act: Tax amount rounded off to nearest whole rupee for INR; 2-decimal precision for other currencies
    const rawGst = taxableBase * 0.18;
    const gstAmount = code === 'INR' ? Math.round(rawGst) : Math.round(rawGst * 100) / 100;

    const buyerState = (workspace.billingDetails?.state || '').toLowerCase();
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (buyerState.includes('haryana')) {
      cgstAmount = code === 'INR' ? Math.round(gstAmount / 2) : Math.round((gstAmount / 2) * 100) / 100;
      sgstAmount =
        code === 'INR' ? gstAmount - cgstAmount : Math.round((gstAmount - cgstAmount) * 100) / 100;
    } else {
      igstAmount = gstAmount;
    }

    const totalAmount =
      code === 'INR' ? taxableBase + gstAmount : Math.round((taxableBase + gstAmount) * 100) / 100;

    return {
      isDomesticIndia: true,
      gstRate: '18%',
      gstAmount,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalAmount,
    };
  }

  /**
   * Enforces plan hierarchy checks to block accidental downgrades on active paid tiers.
   */
  assertPlanTransitionAllowed(workspace: WorkspaceDocument, requestedPlan: string): void {
    const currentPlan = (workspace.plan || 'free').toLowerCase();
    const targetPlan = (requestedPlan || 'growth').toLowerCase();

    const currentRank = PLAN_TIER_RANK[currentPlan] ?? 0;
    const targetRank = PLAN_TIER_RANK[targetPlan] ?? 1;

    const isActive =
      workspace.subscriptionStatus === 'active' &&
      workspace.currentPeriodEnd &&
      new Date(workspace.currentPeriodEnd).getTime() > Date.now();

    if (isActive && targetRank < currentRank) {
      const expDate = new Date(workspace.currentPeriodEnd!).toLocaleDateString();
      throw new BadRequestException(
        `Cannot downgrade an active ${workspace.plan.toUpperCase()} subscription. Your current tier is active until ${expDate}. To switch tiers, please wait for expiration or contact support.`,
      );
    }
  }

  /**
   * Validates coupon code, status, expiration, redemption limits, and statutory currency matching
   */
  async validateCoupon(
    code: string,
    plan?: string,
    currency?: string,
  ): Promise<{
    valid: boolean;
    code: string;
    discountType: 'percentage' | 'fixed';
    discountAmount: number;
    currency: string;
    message?: string;
  }> {
    if (!this.couponModel) {
      throw new BadRequestException('Coupon validation engine is currently unavailable.');
    }

    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new BadRequestException('Coupon code is required.');
    }

    const coupon = await this.couponModel.findOne({ code: cleanCode });
    if (!coupon) {
      throw new BadRequestException(`Coupon code "${cleanCode}" is invalid.`);
    }

    if (!coupon.isActive) {
      throw new BadRequestException(`Coupon code "${cleanCode}" is disabled.`);
    }

    if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
      throw new BadRequestException(`Coupon code "${cleanCode}" has expired.`);
    }

    if (coupon.redemptionCount >= coupon.maxRedemptions) {
      throw new BadRequestException(`Coupon code "${cleanCode}" has reached its maximum redemptions limit.`);
    }

    if (coupon.discountType === 'percentage') {
      if (coupon.discountAmount <= 0 || coupon.discountAmount > 100) {
        throw new BadRequestException('Invalid coupon discount percentage configuration.');
      }
    } else if (coupon.discountType === 'fixed') {
      if (currency && coupon.currency.toUpperCase() !== currency.toUpperCase()) {
        throw new BadRequestException(
          `Coupon "${cleanCode}" is in ${coupon.currency}, which cannot be applied to ${currency.toUpperCase()} checkout.`,
        );
      }
    }

    return {
      valid: true,
      code: coupon.code,
      discountType: coupon.discountType as 'percentage' | 'fixed',
      discountAmount: coupon.discountAmount,
      currency: coupon.currency,
      message:
        coupon.discountType === 'percentage'
          ? `Coupon ${coupon.code} applied: ${coupon.discountAmount}% off`
          : `Coupon ${coupon.code} applied: ${coupon.currency} ${coupon.discountAmount} off`,
    };
  }

  /**
   * Atomically increments coupon redemption count enforcing max redemptions and expiry constraints.
   */
  async redeemCoupon(
    code: string,
    paymentReference: string,
  ): Promise<{ success: boolean; coupon: CouponDocument | null }> {
    if (!this.couponModel) return { success: false, coupon: null };
    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanCode) return { success: false, coupon: null };

    const coupon = await this.couponModel.findOneAndUpdate(
      {
        code: cleanCode,
        isActive: true,
        $expr: { $lt: ['$redemptionCount', '$maxRedemptions'] },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
      },
      {
        $inc: { redemptionCount: 1 },
      },
      { new: true },
    );

    if (!coupon) {
      this.logger.warn(
        `[BillingService] Coupon redemption failed or exhausted: ${cleanCode} for payment reference: ${paymentReference}`,
      );
      return { success: false, coupon: null };
    }

    this.logger.log(
      `[BillingService] Coupon ${cleanCode} redeemed successfully (${coupon.redemptionCount}/${coupon.maxRedemptions}) for payment ${paymentReference}`,
    );
    return { success: true, coupon };
  }

  /**
   * Calculates new subscription period start & end dates:
   * 1. Same-plan renewals: Appends 30 days to existing currentPeriodEnd if still active (no lost days).
   * 2. Plan upgrades: Starts immediately, converting remaining days from lower plan into prorated bonus days.
   * 3. First-time or expired subscription: Starts from now for 30 days.
   */
  async calculateSubscriptionPeriod(
    workspaceId: string,
    targetPlanId: string,
    billingCycle: 'monthly' | 'yearly' = 'monthly',
  ): Promise<{
    periodStart: Date;
    periodEnd: Date;
    isUpgrade: boolean;
    isExtension: boolean;
    bonusDays: number;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const now = new Date();
    const cycleDays = billingCycle === 'yearly' ? 365 : 30;
    const cycleMs = cycleDays * 24 * 60 * 60 * 1000;

    const currentPlan = (workspace.plan || 'free').toLowerCase();
    const targetPlan = (targetPlanId || 'growth').toLowerCase();

    const currentRank = PLAN_TIER_RANK[currentPlan] ?? 0;
    const targetRank = PLAN_TIER_RANK[targetPlan] ?? 1;

    // Downgrade protection
    this.assertPlanTransitionAllowed(workspace, targetPlan);

    const hasActiveSubscription =
      workspace.subscriptionStatus === 'active' &&
      workspace.currentPeriodEnd &&
      new Date(workspace.currentPeriodEnd).getTime() > now.getTime();

    // ── 1. Same-Tier Renewal / Extension: Append cycle to existing expiration ──
    if (hasActiveSubscription && currentPlan === targetPlan) {
      const existingEndMs = new Date(workspace.currentPeriodEnd!).getTime();
      const baseMs = Math.max(now.getTime(), existingEndMs);
      const periodEnd = new Date(baseMs + cycleMs);
      const periodStart = workspace.currentPeriodStart ? new Date(workspace.currentPeriodStart) : now;

      return {
        periodStart,
        periodEnd,
        isUpgrade: false,
        isExtension: true,
        bonusDays: 0,
        message: `Subscription extended by ${cycleDays} days until ${periodEnd.toLocaleDateString()}.`,
      };
    }

    // ── 2. Higher-Tier Upgrade: Immediate start + Prorated bonus days ──
    if (hasActiveSubscription && targetRank > currentRank) {
      const remainingDays = Math.max(
        0,
        Math.ceil((new Date(workspace.currentPeriodEnd!).getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
      );

      const workspaceCurrency = normalizeCurrency(workspace.currency || 'INR');
      const [oldResolved, newResolved] = await Promise.all([
        this.resolvePlanPrice(workspace.plan, workspaceCurrency, 'monthly'),
        this.resolvePlanPrice(targetPlan, workspaceCurrency, 'monthly'),
      ]);
      const oldDailyRate = oldResolved.amount / 30;
      const newDailyRate = newResolved.amount / 30;

      const unusedValue = remainingDays * oldDailyRate;
      const bonusDays = newDailyRate > 0 ? Math.floor(unusedValue / newDailyRate) : 0;
      const bonusMs = bonusDays * 24 * 60 * 60 * 1000;

      const periodStart = now;
      const periodEnd = new Date(now.getTime() + cycleMs + bonusMs);

      return {
        periodStart,
        periodEnd,
        isUpgrade: true,
        isExtension: false,
        bonusDays,
        message: `Plan upgraded to ${targetPlan.toUpperCase()} with ${bonusDays} prorated bonus days added. Active until ${periodEnd.toLocaleDateString()}.`,
      };
    }

    // ── 3. First-Time Purchase or Expired Account ──
    const periodStart = now;
    const periodEnd = new Date(now.getTime() + cycleMs);

    return {
      periodStart,
      periodEnd,
      isUpgrade: targetRank > currentRank,
      isExtension: false,
      bonusDays: 0,
      message: `Subscription activated for ${cycleDays} days until ${periodEnd.toLocaleDateString()}.`,
    };
  }

  createStripeClient(_apiKey?: string): Stripe {
    if (!this.stripeClientService) {
      throw new ServiceUnavailableException(
        'Stripe client service is not initialized.',
      );
    }
    return this.stripeClientService.getClient();
  }

  getRazorpayClient(keyId: string, keySecret: string): any {
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  /**
   * Resiliently update and save a workspace document with automatic conflict resolution & retry.
   * Prevents Mongoose VersionError and stale-document race conditions during concurrent webhook
   * and client-side payment confirmations.
   */
  async saveWorkspaceWithRetry(
    workspaceId: string,
    mutateFn: (ws: WorkspaceDocument) => void | Promise<void>,
    maxRetries = 3,
  ): Promise<WorkspaceDocument> {
    let attempts = 0;
    while (attempts < maxRetries) {
      attempts++;
      const ws = await this.workspaceModel.findById(workspaceId);
      if (!ws) throw new NotFoundException('Workspace not found');

      await mutateFn(ws);

      try {
        await ws.save();
        return ws;
      } catch (err: any) {
        const isVersionError =
          err.name === 'VersionError' ||
          err.code === 11000 ||
          (err.message && err.message.includes('No matching document found for id'));

        if (isVersionError && attempts < maxRetries) {
          this.logger.warn(
            `[BillingService] Concurrent modification on workspace ${workspaceId} (attempt ${attempts}/${maxRetries}): ${err.message}. Retrying with fresh document...`,
          );
          await new Promise((resolve) => setTimeout(resolve, attempts * 50 + Math.floor(Math.random() * 50)));
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Failed to save workspace ${workspaceId} after ${maxRetries} attempts`);
  }

  private sanitizePaymentMethod(pm: any) {
    if (!pm) return null;
    const raw = typeof pm.toObject === 'function' ? pm.toObject() : { ...pm };
    const { encryptedCardPrefill, ...rest } = raw;
    return {
      ...rest,
      gateway:
        raw.gateway ||
        (raw.stripePaymentMethodId
          ? 'stripe'
          : raw.razorpayTokenId || raw.razorpayCustomerId
            ? 'razorpay'
            : 'local'),
      tokenStatus:
        raw.tokenStatus ||
        (raw.stripePaymentMethodId || raw.razorpayTokenId ? 'active' : 'active'),
    };
  }

  private getSanitizedPaymentMethods(workspace: WorkspaceDocument): any[] {
    return (workspace.paymentMethods || []).map((pm) => this.sanitizePaymentMethod(pm));
  }

  private upsertPaymentMethod(
    workspace: WorkspaceDocument,
    entry: {
      id: string;
      gateway: 'stripe' | 'razorpay' | 'local';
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
      createdAt?: Date;
    },
    setDefault?: boolean,
  ): any {
    const methods = workspace.paymentMethods || [];

    const existingIndex = methods.findIndex((m) => {
      if (entry.stripePaymentMethodId && m.stripePaymentMethodId === entry.stripePaymentMethodId) {
        return true;
      }
      if (entry.razorpayTokenId && m.razorpayTokenId === entry.razorpayTokenId) {
        return true;
      }
      if (entry.id && m.id === entry.id) {
        return true;
      }
      if (
        entry.type === 'upi' &&
        entry.upiId &&
        m.type === 'upi' &&
        m.upiId === entry.upiId &&
        (m.gateway === entry.gateway || !m.gateway || m.gateway === 'local')
      ) {
        return true;
      }
      if (
        entry.type === 'card' &&
        entry.last4 &&
        m.type === 'card' &&
        m.last4 === entry.last4 &&
        m.brand === entry.brand &&
        (m.gateway === entry.gateway || !m.gateway || m.gateway === 'local')
      ) {
        return true;
      }
      return false;
    });

    const shouldBeDefault = Boolean(setDefault) || methods.length === 0;
    if (shouldBeDefault) {
      methods.forEach((m) => {
        m.isDefault = false;
      });
    }

    if (existingIndex >= 0) {
      const existing = methods[existingIndex];
      const merged: any = {
        ...(typeof (existing as any).toObject === 'function' ? (existing as any).toObject() : existing),
        ...entry,
        id: existing.id || entry.id,
        isDefault: shouldBeDefault ? true : existing.isDefault,
        createdAt: existing.createdAt || entry.createdAt || new Date(),
      };
      methods[existingIndex] = merged;
      workspace.paymentMethods = methods;
      workspace.markModified?.('paymentMethods');
      return methods[existingIndex];
    }

    const created: any = {
      ...entry,
      isDefault: shouldBeDefault,
      createdAt: entry.createdAt || new Date(),
    };
    methods.push(created);
    workspace.paymentMethods = methods;
    workspace.markModified?.('paymentMethods');
    return created;
  }

  private async ensureStripeCustomer(stripe: Stripe, workspace: WorkspaceDocument): Promise<string> {
    const customerPayload: Stripe.CustomerCreateParams = {
      name: workspace.billingDetails?.companyName || workspace.name,
      email: workspace.billingDetails?.billingEmail || undefined,
      phone: workspace.billingDetails?.phone || undefined,
      metadata: { workspaceId: workspace._id.toString() },
    };
    if (workspace.billingDetails?.addressLine1) {
      customerPayload.address = {
        line1: workspace.billingDetails.addressLine1,
        line2: workspace.billingDetails.addressLine2 || undefined,
        city: workspace.billingDetails.city || undefined,
        state: workspace.billingDetails.state || undefined,
        postal_code: workspace.billingDetails.postalCode || undefined,
        country: workspace.billingDetails.country === 'India' ? 'IN' : 'US',
      };
    }

    if (workspace.stripeCustomerId) {
      try {
        await stripe.customers.update(workspace.stripeCustomerId, {
          name: customerPayload.name,
          email: customerPayload.email,
          phone: customerPayload.phone,
          address: customerPayload.address,
        });
      } catch (err: any) {
        this.logger.warn(`[BillingService] Stripe customer update warning: ${err.message}`);
      }
      return workspace.stripeCustomerId;
    }

    const customer = await stripe.customers.create(customerPayload);
    workspace.stripeCustomerId = customer.id;
    await workspace.save();
    return customer.id;
  }

  private async ensureRazorpayCustomer(razorpay: any, workspace: WorkspaceDocument): Promise<string> {
    const customerPayload: any = {
      name: (workspace.billingDetails?.companyName || workspace.name || 'NotifyIQ Workspace').slice(0, 50),
      fail_existing: '0',
      notes: { workspaceId: workspace._id.toString() },
    };
    if (workspace.billingDetails?.billingEmail) {
      customerPayload.email = workspace.billingDetails.billingEmail;
    }
    if (workspace.billingDetails?.phone) {
      customerPayload.contact = workspace.billingDetails.phone;
    }

    if (workspace.razorpayCustomerId) {
      try {
        if (razorpay.customers?.edit) {
          await razorpay.customers.edit(workspace.razorpayCustomerId, {
            name: customerPayload.name,
            email: customerPayload.email,
            contact: customerPayload.contact,
          });
        }
      } catch (err: any) {
        this.logger.warn(`[BillingService] Razorpay customer update warning: ${err.message}`);
      }
      return workspace.razorpayCustomerId;
    }

    const customer = await razorpay.customers.create(customerPayload);
    workspace.razorpayCustomerId = customer.id;
    await workspace.save();
    return customer.id;
  }

  /**
   * Create a Stripe SetupIntent so users can securely add & save a card via Stripe CardElement
   */
  async createStripeSetupIntent(
    workspaceId: string,
    isDefault: boolean = false,
  ): Promise<{
    setupIntentId: string;
    clientSecret: string;
    publishableKey: string;
    customerId: string;
    isDefault: boolean;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const apiKey = env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;
    const publishableKey = env.STRIPE_PUBLISHABLE_KEY || env.STRIPE_PUBLISHABLE_LEY || '';

    if (isMock) {
      const id = `seti_mock_${Date.now()}`;
      return {
        setupIntentId: id,
        clientSecret: `seti_mock_secret_${Date.now()}`,
        publishableKey: publishableKey || 'pk_test_mock_123',
        customerId: workspace.stripeCustomerId || 'cus_mock_123',
        isDefault: Boolean(isDefault),
      };
    }

    try {
      const stripe = this.createStripeClient(apiKey);
      const customerId = await this.ensureStripeCustomer(stripe, workspace);

      const setupIntent = await stripe.setupIntents.create({
        customer: customerId,
        payment_method_types: ['card'],
        usage: 'off_session',
        metadata: {
          workspaceId,
          isDefault: isDefault ? 'true' : 'false',
        },
      });

      return {
        setupIntentId: setupIntent.id,
        clientSecret: setupIntent.client_secret || '',
        publishableKey,
        customerId,
        isDefault: Boolean(isDefault),
      };
    } catch (err: any) {
      this.logger.error(`[BillingService] Stripe SetupIntent creation failed: ${err.message}`);
      throw new BadRequestException(`Stripe SetupIntent error: ${err.message}`);
    }
  }

  /**
   * Confirm a completed Stripe SetupIntent and save the verified PaymentMethod on workspace
   */
  async confirmStripeSetupIntent(
    workspaceId: string,
    dto: { setupIntentId: string; isDefault?: boolean },
  ): Promise<{
    success: boolean;
    paymentMethod: any;
    paymentMethods: any[];
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const apiKey = env.STRIPE_API_KEY;
    const isMock =
      process.env.MOCK_SERVICES === 'true' ||
      !apiKey ||
      dto.setupIntentId.startsWith('seti_mock_');

    let savedMethod: any = null;

    if (isMock) {
      const pmId = `pm_stripe_mock_${Date.now()}`;
      savedMethod = this.upsertPaymentMethod(
        workspace,
        {
          id: pmId,
          gateway: 'stripe',
          type: 'card',
          brand: 'Visa',
          last4: '4242',
          expiryMonth: '12',
          expiryYear: '28',
          holderName: workspace.billingDetails?.companyName || workspace.name || 'Workspace Cardholder',
          stripePaymentMethodId: pmId,
          stripeSetupIntentId: dto.setupIntentId,
          tokenStatus: 'active',
        },
        dto.isDefault,
      );
      await workspace.save();

      const existingAudit = await this.auditLogModel.findOne({
        workspaceId: workspace._id.toString(),
        action: 'billing.payment_method_added',
        'details.setupIntentId': dto.setupIntentId,
      });
      if (!existingAudit) {
        await this.auditLogModel.create({
          workspaceId: workspace._id.toString(),
          action: 'billing.payment_method_added',
          resource: 'Workspace',
          resourceId: workspace._id.toString(),
          details: {
            paymentGateway: 'Stripe',
            setupIntentId: dto.setupIntentId,
            paymentMethodId: savedMethod.id,
            brand: savedMethod.brand,
            last4: savedMethod.last4,
            mode: 'mock_setup_intent',
          },
        });
      }

      return {
        success: true,
        paymentMethod: this.sanitizePaymentMethod(savedMethod),
        paymentMethods: this.getSanitizedPaymentMethods(workspace),
        message: 'Card saved and verified with Stripe SetupIntent.',
      };
    }

    try {
      const stripe = this.createStripeClient(apiKey);
      const setupIntent = await stripe.setupIntents.retrieve(dto.setupIntentId, {
        expand: ['payment_method'],
      });

      if (setupIntent.metadata?.workspaceId && setupIntent.metadata.workspaceId !== workspaceId) {
        throw new BadRequestException('SetupIntent does not belong to this workspace.');
      }

      if (setupIntent.status !== 'succeeded') {
        throw new BadRequestException(
          `SetupIntent ${dto.setupIntentId} is in status '${setupIntent.status}' and cannot be saved yet.`,
        );
      }

      let pm: any = setupIntent.payment_method;
      if (typeof pm === 'string') {
        pm = await stripe.paymentMethods.retrieve(pm);
      }
      if (!pm || !pm.id) {
        throw new BadRequestException('Stripe SetupIntent completed without an attached PaymentMethod.');
      }

      const customerId = await this.ensureStripeCustomer(stripe, workspace);
      if (!pm.customer) {
        try {
          await stripe.paymentMethods.attach(pm.id, { customer: customerId });
        } catch (attachErr: any) {
          this.logger.warn(`[BillingService] PaymentMethod attach notice: ${attachErr.message}`);
        }
      }

      const isDefault =
        dto.isDefault ??
        (setupIntent.metadata?.isDefault === 'true' || (workspace.paymentMethods || []).length === 0);

      if (isDefault) {
        try {
          await stripe.customers.update(customerId, {
            invoice_settings: { default_payment_method: pm.id },
          });
        } catch (defaultErr: any) {
          this.logger.warn(`[BillingService] Could not set Stripe default PM: ${defaultErr.message}`);
        }
      }

      const card = pm.card || {};
      const brandName = card.brand
        ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
        : 'Card';

      await this.saveWorkspaceWithRetry(workspaceId, (ws) => {
        savedMethod = this.upsertPaymentMethod(
          ws,
          {
            id: pm.id,
            gateway: 'stripe',
            type: 'card',
            brand: brandName,
            last4: card.last4 || '4242',
            expiryMonth: String(card.exp_month || '12').padStart(2, '0'),
            expiryYear: String(card.exp_year || '2028').slice(-2),
            holderName: pm.billing_details?.name || ws.billingDetails?.companyName || ws.name,
            stripePaymentMethodId: pm.id,
            stripeSetupIntentId: setupIntent.id,
            tokenStatus: 'active',
          },
          isDefault,
        );
      });

      const existingAudit = await this.auditLogModel.findOne({
        workspaceId: workspace._id.toString(),
        action: 'billing.payment_method_added',
        $or: [
          { 'details.setupIntentId': setupIntent.id },
          { 'details.stripePaymentMethodId': pm.id },
        ],
      });
      if (!existingAudit) {
        await this.auditLogModel.create({
          workspaceId: workspace._id.toString(),
          action: 'billing.payment_method_added',
          resource: 'Workspace',
          resourceId: workspace._id.toString(),
          details: {
            paymentGateway: 'Stripe',
            setupIntentId: setupIntent.id,
            stripePaymentMethodId: pm.id,
            brand: savedMethod.brand,
            last4: savedMethod.last4,
            mode: 'setup_intent',
          },
        });
      }

      return {
        success: true,
        paymentMethod: this.sanitizePaymentMethod(savedMethod),
        paymentMethods: this.getSanitizedPaymentMethods(workspace),
        message: `${savedMethod.brand} •••• ${savedMethod.last4} verified & saved via Stripe SetupIntent.`,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`[BillingService] Stripe SetupIntent confirmation error: ${err.message}`);
      throw new BadRequestException(`Stripe SetupIntent confirmation failed: ${err.message}`);
    }
  }

  /**
   * Tokenize a Razorpay Card / UPI VPA explicitly, via ₹1 verification order
   */
  async tokenizeRazorpayMethod(
    workspaceId: string,
    dto: {
      method: 'card' | 'upi';
      holderName?: string;
      cardNumber?: string;
      expiryMonth?: string;
      expiryYear?: string;
      cvv?: string;
      upiId?: string;
      isDefault?: boolean;
      authorizeViaOrder?: boolean;
    },
  ): Promise<any> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const keyId = env.RAZORPAY_KEY_ID;
    const keySecret = env.RAZORPAY_KEY_SECRET;
    const isMock = process.env.MOCK_SERVICES === 'true' || !keyId || !keySecret;

    // UPI VPA Tokenization / Registration
    if (dto.method === 'upi') {
      const vpa = (dto.upiId || '').trim();
      if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(vpa)) {
        throw new BadRequestException('Please enter a valid UPI ID (e.g. name@okhdfcbank).');
      }

      let customerId = workspace.razorpayCustomerId || `cust_mock_${Date.now()}`;
      if (!isMock) {
        try {
          const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
          customerId = await this.ensureRazorpayCustomer(razorpay, workspace);
        } catch (err: any) {
          this.logger.warn(`[BillingService] Razorpay customer creation note: ${err.message}`);
        }
      }

      const pmId = `pm_rzp_upi_${Date.now()}`;
      const saved = this.upsertPaymentMethod(
        workspace,
        {
          id: pmId,
          gateway: 'razorpay',
          type: 'upi',
          brand: 'UPI',
          upiId: vpa,
          holderName: dto.holderName?.trim() || workspace.billingDetails?.companyName || workspace.name || 'UPI Account',
          razorpayCustomerId: customerId,
          tokenStatus: 'active',
        },
        dto.isDefault,
      );
      await workspace.save();

      await this.auditLogModel.create({
        workspaceId: workspace._id.toString(),
        action: 'billing.payment_method_added',
        resource: 'Workspace',
        resourceId: workspace._id.toString(),
        details: {
          paymentGateway: 'Razorpay',
          method: 'upi',
          upiId: vpa,
          customerId,
          mode: 'upi_vpa_saved',
        },
      });

      return {
        success: true,
        gateway: 'razorpay',
        method: 'upi',
        status: 'active',
        explicitTokenSupported: true,
        customerId,
        paymentMethod: this.sanitizePaymentMethod(saved),
        paymentMethods: this.getSanitizedPaymentMethods(workspace),
        message: `UPI ID ${vpa} saved and linked to Razorpay.`,
      };
    }

    // Card Tokenization via PCI-DSS and RBI CoFT compliant ₹1 refundable verification order
    const holderName =
      dto.holderName?.trim() || workspace.billingDetails?.companyName || workspace.name || 'Cardholder';

    if (isMock) {
      const mockCustomerId = workspace.razorpayCustomerId || `cust_mock_${Date.now()}`;
      return {
        success: true,
        gateway: 'razorpay',
        method: 'card',
        status: 'requires_authorization',
        explicitTokenSupported: true,
        orderId: `order_tok_mock_${Date.now()}`,
        amount: 100,
        currency: 'INR',
        keyId: keyId || 'rzp_test_mockkey123',
        customerId: mockCustomerId,
        message: 'Mock ₹1 refundable verification order created for Razorpay tokenization.',
      };
    }

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    let customerId: string;
    try {
      customerId = await this.ensureRazorpayCustomer(razorpay, workspace);
    } catch (custErr: any) {
      this.logger.error(`[BillingService] Failed to ensure Razorpay customer: ${custErr.message}`);
      throw new BadRequestException(`Razorpay customer initialization failed: ${custErr.message}`);
    }

    try {
      const order = await razorpay.orders.create({
        amount: 100,
        currency: 'INR',
        receipt: `tok_${Date.now()}`,
        notes: {
          workspaceId,
          purpose: 'tokenize_card',
          customerId,
          isDefault: dto.isDefault ? 'true' : 'false',
          holderName,
        },
      });

      return {
        success: true,
        gateway: 'razorpay',
        method: 'card',
        status: 'requires_authorization',
        explicitTokenSupported: true,
        orderId: order.id,
        amount: 100,
        currency: 'INR',
        keyId,
        customerId,
        message: 'Complete ₹1 refundable bank authentication on Razorpay to issue a verified card token.',
      };
    } catch (orderErr: any) {
      this.logger.error(`[BillingService] Razorpay ₹1 verification order failed: ${orderErr.message}`);
      throw new BadRequestException(`Could not create Razorpay verification order: ${orderErr.message}`);
    }
  }

  /**
   * Verify a ₹1 Razorpay tokenization order payment, extract token_id, save PM, and auto-refund ₹1
   */
  async verifyRazorpayTokenOrder(
    workspaceId: string,
    dto: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      isDefault?: boolean;
      holderName?: string;
    },
  ): Promise<{
    success: boolean;
    refunded: boolean;
    paymentMethod: any;
    paymentMethods: any[];
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const keyId = env.RAZORPAY_KEY_ID;
    const keySecret = env.RAZORPAY_KEY_SECRET;
    const isMock =
      process.env.MOCK_SERVICES === 'true' ||
      !keyId ||
      !keySecret ||
      dto.razorpay_order_id.startsWith('order_tok_mock_');

    if (isMock) {
      const tokenId = `tok_mock_auth_${Date.now()}`;
      const pm = this.upsertPaymentMethod(
        workspace,
        {
          id: `pm_rzp_${tokenId}`,
          gateway: 'razorpay',
          type: 'card',
          brand: 'Visa',
          last4: '4242',
          expiryMonth: '12',
          expiryYear: '28',
          holderName: dto.holderName || workspace.name || 'Cardholder',
          razorpayTokenId: tokenId,
          razorpayCustomerId: workspace.razorpayCustomerId || 'cust_mock_123',
          tokenStatus: 'active',
        },
        dto.isDefault,
      );
      await workspace.save();

      return {
        success: true,
        refunded: true,
        paymentMethod: this.sanitizePaymentMethod(pm),
        paymentMethods: this.getSanitizedPaymentMethods(workspace),
        message: 'Card tokenized via ₹1 verification and automatically refunded.',
      };
    }

    const generatedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${dto.razorpay_order_id}|${dto.razorpay_payment_id}`)
      .digest('hex');

    const expectedBuf = Buffer.from(generatedSignature, 'utf8');
    const actualBuf = Buffer.from(dto.razorpay_signature, 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new BadRequestException('Cryptographic payment verification failed. Invalid Razorpay verification signature.');
    }

    try {
      const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      let payment: any = await razorpay.payments.fetch(dto.razorpay_payment_id);

      if (payment.order_id && payment.order_id !== dto.razorpay_order_id) {
        throw new BadRequestException('Payment does not correspond to verification order.');
      }

      if (payment.status !== 'captured' && payment.status !== 'authorized') {
        throw new BadRequestException(`Verification payment is in status '${payment.status}'.`);
      }

      if (payment.status === 'authorized') {
        payment = await razorpay.payments.capture(dto.razorpay_payment_id, payment.amount || 100, 'INR');
      }

      let tokenId: string | undefined = payment.token_id || undefined;
      const customerId = payment.customer_id || workspace.razorpayCustomerId;

      if (!tokenId && customerId && typeof (razorpay.customers as any)?.fetchTokens === 'function') {
        try {
          const tokensRes = await (razorpay.customers as any).fetchTokens(customerId);
          const match = (tokensRes?.items || []).find(
            (t: any) => !payment.card?.last4 || t.card?.last4 === payment.card.last4,
          );
          if (match?.id) tokenId = match.id;
        } catch (tokErr: any) {
          this.logger.warn(`[BillingService] Could not fetch Razorpay customer tokens: ${tokErr.message}`);
        }
      }

      let refunded = false;
      try {
        await razorpay.payments.refund(dto.razorpay_payment_id, {
          amount: Number(payment.amount || 100),
          notes: {
            workspaceId,
            purpose: 'tokenize_card_refund',
          },
        });
        refunded = true;
      } catch (refundErr: any) {
        this.logger.warn(`[BillingService] ₹1 auto-refund deferred/failed: ${refundErr.message}`);
      }

      const card = payment.card || {};
      const brand = card.network || 'Card';
      const last4 = card.last4 || '****';
      const expMonth = card.expiry_month ? String(card.expiry_month).padStart(2, '0') : '12';
      const expYear = card.expiry_year ? String(card.expiry_year).slice(-2) : '28';

      let pm: any = null;
      await this.saveWorkspaceWithRetry(workspaceId, (ws) => {
        pm = this.upsertPaymentMethod(
          ws,
          {
            id: tokenId ? `pm_rzp_${tokenId}` : `pm_rzp_${payment.id}`,
            gateway: 'razorpay',
            type: 'card',
            brand,
            last4,
            expiryMonth: expMonth,
            expiryYear: expYear,
            holderName: dto.holderName || card.name || ws.billingDetails?.companyName || ws.name,
            razorpayTokenId: tokenId,
            razorpayCustomerId: customerId || undefined,
            tokenStatus: 'active',
          },
          dto.isDefault,
        );
      });

      const existingAudit = await this.auditLogModel.findOne({
        workspaceId: workspace._id.toString(),
        action: 'billing.payment_method_added',
        'details.transactionId': dto.razorpay_payment_id,
      });
      if (!existingAudit) {
        await this.auditLogModel.create({
          workspaceId: workspace._id.toString(),
          action: 'billing.payment_method_added',
          resource: 'Workspace',
          resourceId: workspace._id.toString(),
          details: {
            paymentGateway: 'Razorpay',
            transactionId: dto.razorpay_payment_id,
            orderId: dto.razorpay_order_id,
            razorpayTokenId: tokenId || null,
            brand,
            last4,
            refunded,
            mode: 'rupee_verification_token',
          },
        });
      }

      return {
        success: true,
        refunded,
        paymentMethod: this.sanitizePaymentMethod(pm),
        paymentMethods: this.getSanitizedPaymentMethods(workspace),
        message: refunded
          ? `${brand} •••• ${last4} tokenized with Razorpay and ₹1 verification charge automatically refunded.`
          : `${brand} •••• ${last4} tokenized with Razorpay.`,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`[BillingService] Razorpay token verification failed: ${err.message}`);
      throw new BadRequestException(`Razorpay token verification failed: ${err.message}`);
    }
  }

  /**
   * Prepare Razorpay order + prefill details for checkout launch
   */
  async prepareRazorpayPayment(
    workspaceId: string,
    dto: { plan?: string; paymentMethodId?: string; methodType?: 'card' | 'upi'; billingDetails?: Record<string, any>; couponCode?: string },
  ): Promise<{
    orderId: string;
    amount: number;
    baseAmount: number;
    discountAmount: number;
    taxableBase: number;
    gstAmount: number;
    currency: string;
    keyId: string;
    customerId: string;
    plan: string;
    couponCode?: string;
    selectedMethod: any;
    razorpayTokenId: string | null;
    prefillCard: null;
    prefill: {
      name: string;
      email?: string;
      contact?: string;
      method?: 'card' | 'upi';
      vpa?: string;
    };
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const plan = dto.plan || 'growth';
    this.assertPlanTransitionAllowed(workspace, plan);

    if (dto.billingDetails && Object.keys(dto.billingDetails).length > 0) {
      workspace.billingDetails = {
        ...(workspace.billingDetails || {}),
        ...dto.billingDetails,
      };
      await workspace.save();
    }

    const currency = normalizeCurrency(workspace.currency || 'INR');
    if (!isRazorpayCurrencySupported(currency)) {
      throw new BadRequestException(
        `Razorpay does not support currency '${currency}'. Please use Stripe for ${currency} checkout or update your workspace currency.`,
      );
    }

    const resolvedPrice = await this.resolvePlanPrice(plan, currency, 'monthly');
    const baseAmount = resolvedPrice.amount;

    // GST Statutory Rule (Section 15(3)(a) CGST Act): Apply coupon discount first, then compute GST by jurisdiction
    let discountAmount = 0;
    let appliedCouponCode: string | undefined = undefined;
    if (dto.couponCode) {
      const couponValidation = await this.validateCoupon(dto.couponCode, plan, currency);
      if (couponValidation.discountType === 'percentage') {
        discountAmount = Math.round(((baseAmount * couponValidation.discountAmount) / 100) * 100) / 100;
      } else {
        discountAmount = Math.round(couponValidation.discountAmount * 100) / 100;
      }
      discountAmount = Math.min(baseAmount, discountAmount);
      appliedCouponCode = couponValidation.code;
    }

    const taxableBase = Math.max(0, Math.round((baseAmount - discountAmount) * 100) / 100);
    const tax = this.calculateTaxBreakdown(taxableBase, currency, workspace);
    const gstAmount = tax.gstAmount;
    const totalAmountMinor = toMinorUnits(tax.totalAmount, currency);

    let selectedMethodRaw: any = null;
    if (dto.paymentMethodId) {
      selectedMethodRaw = (workspace.paymentMethods || []).find((m) => m.id === dto.paymentMethodId);
      if (!selectedMethodRaw) {
        throw new NotFoundException('Selected payment method was not found in workspace.');
      }
    }

    const keyId = env.RAZORPAY_KEY_ID || '';
    const keySecret = env.RAZORPAY_KEY_SECRET || '';
    const isMock = process.env.MOCK_SERVICES === 'true' || !keyId || !keySecret;

    let orderId = `order_mock_${Date.now()}`;
    let customerId = workspace.razorpayCustomerId || `cust_mock_${Date.now()}`;

    if (!isMock) {
      try {
        const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
        customerId = await this.ensureRazorpayCustomer(razorpay, workspace);
        const order = await razorpay.orders.create({
          amount: totalAmountMinor,
          currency,
          receipt: `rcpt_${Date.now()}`,
          notes: {
            workspaceId,
            plan,
            currency,
            couponCode: appliedCouponCode || '',
            discountAmount: discountAmount.toString(),
            taxableBase: taxableBase.toString(),
            hsn: '998314',
            gstRate: tax.gstRate,
            purpose: 'subscription_payment',
            paymentMethodId: selectedMethodRaw?.id || '',
            companyName: (workspace.billingDetails?.companyName || workspace.name || '').slice(0, 40),
            billingEmail: (workspace.billingDetails?.billingEmail || '').slice(0, 40),
            taxId: (workspace.billingDetails?.taxId || '').slice(0, 40),
            phone: (workspace.billingDetails?.phone || '').slice(0, 40),
            city: (workspace.billingDetails?.city || '').slice(0, 40),
            postalCode: (workspace.billingDetails?.postalCode || '').slice(0, 40),
          },
        });
        orderId = order.id;
      } catch (err: any) {
        this.logger.error(`[BillingService] Razorpay order prep failed: ${err.message}`);
        throw new BadRequestException(`Razorpay order initialization failed: ${err.message}`);
      }
    }

    const resolvedMethodType: 'card' | 'upi' | undefined =
      selectedMethodRaw?.type === 'upi'
        ? 'upi'
        : selectedMethodRaw?.type === 'card'
          ? 'card'
          : dto.methodType;

    return {
      orderId,
      amount: totalAmountMinor,
      baseAmount,
      discountAmount,
      taxableBase,
      gstAmount,
      currency,
      keyId: keyId || 'rzp_test_mockkey123',
      customerId,
      plan,
      couponCode: appliedCouponCode,
      selectedMethod: this.sanitizePaymentMethod(selectedMethodRaw),
      razorpayTokenId: selectedMethodRaw?.razorpayTokenId || null,
      prefillCard: null,
      prefill: {
        name:
          selectedMethodRaw?.holderName ||
          workspace.billingDetails?.companyName ||
          workspace.name ||
          'Workspace Admin',
        email: workspace.billingDetails?.billingEmail || undefined,
        contact: workspace.billingDetails?.phone || undefined,
        method: resolvedMethodType,
        vpa: selectedMethodRaw?.type === 'upi' ? selectedMethodRaw.upiId || undefined : undefined,
      },
      message: tax.isDomesticIndia
        ? `Razorpay checkout order prepared in ${currency} with 18% GST calculation.`
        : `Razorpay checkout order prepared in ${currency} (0% Export of Services).`,
    };
  }

  /**
   * Generate an in-app Stripe PaymentIntent without page redirection
   */
  async createStripePaymentIntent(
    workspaceId: string,
    plan: string = 'growth',
    paymentMethodId?: string,
    billingDetails?: Record<string, any>,
    couponCode?: string,
  ): Promise<{
    clientSecret: string;
    paymentIntentId: string;
    publishableKey: string;
    amount: number;
    baseAmount?: number;
    gstAmount?: number;
    currency: string;
    plan: string;
    status?: string;
    customerId?: string;
    paymentMethodId?: string | null;
    couponCode?: string;
    discountAmount?: number;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    this.assertPlanTransitionAllowed(workspace, plan);

    if (billingDetails && Object.keys(billingDetails).length > 0) {
      workspace.billingDetails = {
        ...(workspace.billingDetails || {}),
        ...billingDetails,
      };
      await workspace.save();
    }

    const currency = normalizeCurrency(workspace.currency || 'USD');
    const resolvedPrice = await this.resolvePlanPrice(plan, currency, 'monthly');
    const baseAmount = resolvedPrice.amount;

    let discountAmount = 0;
    let appliedCouponCode: string | undefined = undefined;
    if (couponCode) {
      const couponValidation = await this.validateCoupon(couponCode, plan, currency);
      if (couponValidation.discountType === 'percentage') {
        discountAmount = Math.round(((baseAmount * couponValidation.discountAmount) / 100) * 100) / 100;
      } else {
        discountAmount = Math.round(couponValidation.discountAmount * 100) / 100;
      }
      discountAmount = Math.min(baseAmount, discountAmount);
      appliedCouponCode = couponValidation.code;
    }

    const taxableBase = Math.max(0, Math.round((baseAmount - discountAmount) * 100) / 100);
    const tax = this.calculateTaxBreakdown(taxableBase, currency, workspace);
    const amountMinorUnits = toMinorUnits(tax.totalAmount, currency);

    const apiKey = (env as any).STRIPE_SECRET_KEY || env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    if (isMock) {
      return {
        clientSecret: `pi_mock_secret_${Date.now()}`,
        paymentIntentId: `pi_mock_${Date.now()}`,
        status: 'requires_confirmation',
        publishableKey: env.STRIPE_PUBLISHABLE_KEY || env.STRIPE_PUBLISHABLE_LEY || 'pk_test_mock_123',
        amount: tax.totalAmount,
        baseAmount,
        gstAmount: tax.gstAmount,
        currency,
        plan,
        customerId: workspace.stripeCustomerId || 'cus_mock_123',
        paymentMethodId: null,
        couponCode: appliedCouponCode,
        discountAmount,
      };
    }

    try {
      const stripe = this.createStripeClient(apiKey);
      const customerId = await this.ensureStripeCustomer(stripe, workspace);

      let selectedSavedMethod: any = null;
      if (paymentMethodId) {
        selectedSavedMethod = (workspace.paymentMethods || []).find(
          (m) => m.id === paymentMethodId || m.stripePaymentMethodId === paymentMethodId,
        );
      }

      const intentParams: Stripe.PaymentIntentCreateParams = {
        amount: amountMinorUnits,
        currency: currency.toLowerCase(),
        customer: customerId,
        payment_method_types: ['card'],
        description: `NotifyIQ ${plan.toUpperCase()} Plan Subscription`,
        receipt_email: workspace.billingDetails?.billingEmail || undefined,
        metadata: {
          workspaceId,
          plan,
          currency,
          couponCode: appliedCouponCode || '',
          discountAmount: discountAmount.toFixed(2),
          taxableBase: taxableBase.toFixed(2),
          gstRate: tax.gstRate,
          gstAmount: tax.gstAmount.toFixed(2),
          companyName: workspace.billingDetails?.companyName || workspace.name || '',
          billingEmail: workspace.billingDetails?.billingEmail || '',
          taxId: workspace.billingDetails?.taxId || '',
          phone: workspace.billingDetails?.phone || '',
          address: `${workspace.billingDetails?.addressLine1 || ''} ${workspace.billingDetails?.city || ''} ${workspace.billingDetails?.country || ''}`.trim(),
        },
      };

      if (selectedSavedMethod?.stripePaymentMethodId) {
        intentParams.payment_method = selectedSavedMethod.stripePaymentMethodId;
        intentParams.confirm = true;
        intentParams.off_session = true;
      } else {
        intentParams.setup_future_usage = 'off_session';
      }

      const paymentIntent = await stripe.paymentIntents.create(intentParams);

      return {
        clientSecret: paymentIntent.client_secret || '',
        paymentIntentId: paymentIntent.id,
        status: paymentIntent.status,
        publishableKey: env.STRIPE_PUBLISHABLE_KEY || env.STRIPE_PUBLISHABLE_LEY || '',
        amount: tax.totalAmount,
        baseAmount,
        gstAmount: tax.gstAmount,
        currency,
        plan,
        customerId,
        paymentMethodId: selectedSavedMethod?.stripePaymentMethodId || null,
        couponCode: appliedCouponCode,
        discountAmount,
      };
    } catch (err: any) {
      this.logger.error(`[BillingService] Stripe PaymentIntent creation failed: ${err.message}`);
      throw new BadRequestException(`Stripe error: ${err.message}`);
    }
  }

  /**
   * Generates a consecutive sequential invoice number (e.g. INV-2026-00001)
   * complying with statutory Indian GST Rule 46 via atomic MongoDB increment.
   */
  async generateSequentialInvoiceNumber(year: number = new Date().getFullYear()): Promise<string> {
    if (this.invoiceCounterModel) {
      try {
        const counter = await this.invoiceCounterModel.findOneAndUpdate(
          { year },
          { $inc: { seq: 1 } },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        );
        const sequencePadded = String(counter.seq).padStart(5, '0');
        return `INV-${year}-${sequencePadded}`;
      } catch (err: any) {
        this.logger.error(`[BillingService] Sequential invoice number generation failed: ${err.message}`);
      }
    }
    return `INV-${year}-${String(Date.now() % 100000).padStart(5, '0')}`;
  }

  /**
   * Creates and persists a dedicated Invoice entity complying with GST Rule 46
   */
  async createDedicatedInvoice(params: {
    workspaceId: string;
    workspace: WorkspaceDocument;
    plan: string;
    billingPeriodStart: Date;
    billingPeriodEnd: Date;
    currency: string;
    baseAmount: number;
    discountAmount?: number;
    taxableAmount?: number;
    gstRate?: string;
    cgstAmount?: number;
    sgstAmount?: number;
    igstAmount?: number;
    totalAmount: number;
    paymentGateway: 'stripe' | 'razorpay' | 'local';
    paymentId: string;
    orderId?: string | null;
    status?: 'paid' | 'refunded';
    couponCode?: string | null;
    paymentMethodUsed?: string;
    notes?: string;
  }): Promise<{ invoiceNumber: string; invoice: any }> {
    const existingInvoice = this.invoiceModel
      ? await this.invoiceModel.findOne({ paymentId: params.paymentId })
      : null;

    if (existingInvoice) {
      return { invoiceNumber: existingInvoice.invoiceNumber, invoice: existingInvoice };
    }

    const year = params.billingPeriodStart ? new Date(params.billingPeriodStart).getFullYear() : new Date().getFullYear();
    const invoiceNumber = await this.generateSequentialInvoiceNumber(year);

    const discountAmount = params.discountAmount || 0;
    const taxableAmount = params.taxableAmount ?? Math.max(0, params.baseAmount - discountAmount);
    const isIndia = isIndianTaxJurisdiction(params.workspace.billingDetails?.country, params.currency);
    const gstRate = params.gstRate || (isIndia ? '18%' : '0%');

    let cgstAmount = params.cgstAmount || 0;
    let sgstAmount = params.sgstAmount || 0;
    let igstAmount = params.igstAmount || 0;

    if (isIndia && gstRate === '18%' && !cgstAmount && !sgstAmount && !igstAmount) {
      const tax = this.calculateTaxBreakdown(taxableAmount, params.currency, params.workspace);
      cgstAmount = tax.cgstAmount;
      sgstAmount = tax.sgstAmount;
      igstAmount = tax.igstAmount;
    }

    const sellerDetails = {
      legalName: 'Aadi IT Services LLP',
      tradeName: 'NotifyIQ',
      gstin: '07AAAAA0000A1Z5',
      pan: 'AAAAA0000A',
      hsnCode: '998314',
      addressLine1: 'Tower B, Cyber City, Sector 24',
      city: 'Gurugram',
      state: 'Haryana',
      postalCode: '122002',
      country: 'India',
      supportEmail: 'billing@aadiitservices.com',
    };

    const buyerDetails = {
      companyName: params.workspace.billingDetails?.companyName || params.workspace.name || '',
      taxId: params.workspace.billingDetails?.taxId || 'URP (Unregistered Person)',
      billingEmail: params.workspace.billingDetails?.billingEmail || '',
      phone: params.workspace.billingDetails?.phone || '',
      addressLine1: params.workspace.billingDetails?.addressLine1 || '',
      city: params.workspace.billingDetails?.city || '',
      state: params.workspace.billingDetails?.state || '',
      postalCode: params.workspace.billingDetails?.postalCode || '',
      country: params.workspace.billingDetails?.country || 'India',
    };

    const details = {
      invoiceNumber,
      paymentGateway: params.paymentGateway === 'stripe' ? 'Stripe' : params.paymentGateway === 'razorpay' ? 'Razorpay' : 'Local',
      paymentMethodUsed: params.paymentMethodUsed || 'Direct Gateway',
      transactionId: params.paymentId,
      amount: params.totalAmount,
      totalAmount: params.totalAmount,
      baseAmount: params.baseAmount,
      discountAmount,
      taxableAmount,
      gstAmount: cgstAmount + sgstAmount + igstAmount,
      currency: params.currency,
      gstApplied: gstRate === '18%' ? '18% GST (HSN 998314)' : '0% (Export of Services)',
      plan: params.plan,
      notes: params.notes || `${params.plan.toUpperCase()} Subscription Payment`,
      paidAt: params.billingPeriodStart,
      status: 'PAID',
    };

    let invoiceDoc: any = null;
    if (this.invoiceModel) {
      try {
        invoiceDoc = await this.invoiceModel.create({
          workspaceId: params.workspaceId,
          invoiceNumber,
          plan: params.plan,
          billingPeriodStart: params.billingPeriodStart,
          billingPeriodEnd: params.billingPeriodEnd,
          currency: params.currency,
          baseAmount: params.baseAmount,
          discountAmount,
          taxableAmount,
          gstRate,
          cgstAmount,
          sgstAmount,
          igstAmount,
          totalAmount: params.totalAmount,
          paymentGateway: params.paymentGateway,
          paymentId: params.paymentId,
          orderId: params.orderId || null,
          status: params.status || 'paid',
          sellerDetails,
          buyerDetails,
          couponCode: params.couponCode || null,
          notes: params.notes || '',
          details,
        });
      } catch (err: any) {
        this.logger.error(`[BillingService] Failed saving dedicated Invoice entity: ${err.message}`);
      }
    }

    try {
      await this.auditLogModel.create({
        workspaceId: params.workspaceId,
        action: 'billing.payment_succeeded',
        resource: 'Workspace',
        resourceId: params.workspaceId,
        details,
      });
    } catch (auditErr: any) {
      this.logger.warn(`[BillingService] Audit log creation warning: ${auditErr.message}`);
    }

    return { invoiceNumber, invoice: invoiceDoc || details };
  }

  /**
   * Confirm Stripe PaymentIntent in-app and activate workspace plan with renewal/proration extension logic
   */
  async confirmStripePaymentIntent(
    workspaceId: string,
    dto: { paymentIntentId: string; plan?: string; savePaymentMethod?: boolean },
  ): Promise<{
    success: boolean;
    requiresAction?: boolean;
    clientSecret?: string;
    transactionId: string;
    invoiceNumber?: string;
    plan: string;
    amount: number;
    currency: string;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const apiKey = (env as any).STRIPE_SECRET_KEY || env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey || dto.paymentIntentId.startsWith('pi_mock_');

    let plan = dto.plan || 'growth';
    const workspaceCurrency = normalizeCurrency(workspace.currency || 'USD');
    let currency = workspaceCurrency;
    let amount = 0;
    let baseAmount = 0;
    let taxableAmount = 0;
    let stripePaymentMethodLabel = 'Stripe In-App Payment';
    let pmToUpsert: any = null;
    let appliedCouponCode: string | null = null;
    let discountAmount = 0;

    if (!isMock) {
      try {
        const stripe = this.createStripeClient(apiKey);
        let pi = await stripe.paymentIntents.retrieve(dto.paymentIntentId, {
          expand: ['payment_method'],
        });

        if (pi.metadata?.workspaceId && pi.metadata.workspaceId !== workspaceId) {
          throw new BadRequestException('Payment does not belong to this workspace');
        }

        // 1. STATE: requires_confirmation -> Attempt server-side confirmation
        if (pi.status === 'requires_confirmation') {
          try {
            pi = await stripe.paymentIntents.confirm(dto.paymentIntentId, {
              expand: ['payment_method'],
            });
          } catch (confirmErr: any) {
            this.logger.error(`[BillingService] Stripe confirmation error: ${confirmErr.message}`);
            throw new BadRequestException(confirmErr.message || 'Payment confirmation failed');
          }
        }

        const piCurrency = pi.currency ? normalizeCurrency(pi.currency) : workspaceCurrency;

        // 2. STATE: requires_action -> 3D Secure / SCA Challenge required
        if (pi.status === 'requires_action') {
          const actionAmount = pi.amount ? fromMinorUnits(pi.amount, piCurrency) : 0;
          return {
            success: false,
            requiresAction: true,
            clientSecret: pi.client_secret || '',
            transactionId: pi.id,
            plan: pi.metadata?.plan || dto.plan || 'growth',
            amount: actionAmount,
            currency: piCurrency,
            message: 'Additional 3D Secure authentication required',
          };
        }

        // 3. STATE: requires_payment_method -> Card declined or invalid
        if (pi.status === 'requires_payment_method') {
          const declineMsg =
            pi.last_payment_error?.message ||
            'Payment method was declined or requires re-entry. Please check card details or use another payment method.';
          throw new BadRequestException(declineMsg);
        }

        // 4. STATE: must be succeeded
        if (pi.status !== 'succeeded') {
          throw new BadRequestException(
            `PaymentIntent ${dto.paymentIntentId} is in status '${pi.status}' and cannot be completed.`,
          );
        }

        plan = pi.metadata?.plan || dto.plan || 'growth';
        currency = piCurrency;
        if (!pi.amount) {
          const resolved = await this.resolvePlanPrice(plan, currency, 'monthly');
          const resolvedTax = this.calculateTaxBreakdown(resolved.amount, currency, workspace);
          amount = resolvedTax.totalAmount;
        } else {
          amount = fromMinorUnits(pi.amount, currency);
        }
        appliedCouponCode = pi.metadata?.couponCode || null;
        discountAmount = Number(pi.metadata?.discountAmount || 0);
        const metaTaxable = Number(pi.metadata?.taxableBase || 0);
        taxableAmount = metaTaxable > 0 ? metaTaxable : amount;
        baseAmount = taxableAmount + discountAmount;

        if (appliedCouponCode) {
          await this.redeemCoupon(appliedCouponCode, dto.paymentIntentId);
        }

        const pm = pi.payment_method as any;
        if (pm?.card && dto.savePaymentMethod !== false) {
          const card = pm.card;
          const brandName = card.brand
            ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
            : 'Visa';
          stripePaymentMethodLabel = `${brandName} •••• ${card.last4 || '4242'}`;

          pmToUpsert = {
            id: pm.id,
            gateway: 'stripe',
            type: 'card',
            brand: brandName,
            last4: card.last4 || '4242',
            expiryMonth: String(card.exp_month || '12').padStart(2, '0'),
            expiryYear: String(card.exp_year || '28').slice(-2),
            holderName: pm.billing_details?.name || workspace.billingDetails?.companyName || workspace.name,
            stripePaymentMethodId: pm.id,
            tokenStatus: 'active',
          };
        }
      } catch (err: any) {
        if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
        this.logger.error(`[BillingService] Stripe payment confirmation error: ${err.message}`);
        throw new BadRequestException(`Stripe confirmation failed: ${err.message}`);
      }
    } else {
      const resolved = await this.resolvePlanPrice(plan, currency, 'monthly');
      baseAmount = resolved.amount;
      taxableAmount = resolved.amount;
      const mockTax = this.calculateTaxBreakdown(taxableAmount, currency, workspace);
      amount = mockTax.totalAmount;
    }

    const tax = this.calculateTaxBreakdown(taxableAmount, currency, workspace);

    const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays, message: periodMsg } =
      await this.calculateSubscriptionPeriod(workspaceId, plan);

    // Persist workspace plan activation without mutating authoritative workspace.currency
    try {
      await this.saveWorkspaceWithRetry(workspaceId, (ws) => {
        if (pmToUpsert) {
          pmToUpsert.holderName = pmToUpsert.holderName || ws.billingDetails?.companyName || ws.name;
          this.upsertPaymentMethod(ws, pmToUpsert);
        }
        ws.plan = plan;
        ws.active = true;
        ws.subscriptionStatus = 'active';
        ws.currentPeriodStart = periodStart;
        ws.currentPeriodEnd = periodEnd;
        ws.cancelAtPeriodEnd = false;
      });
    } catch (saveErr: any) {
      this.logger.warn(`[BillingService] Concurrency fallback in confirmStripePaymentIntent: ${saveErr.message}`);
      await this.workspaceModel.updateOne(
        { _id: workspaceId },
        {
          $set: {
            plan,
            active: true,
            subscriptionStatus: 'active',
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
          },
        },
      );
    }

    const { invoiceNumber } = await this.createDedicatedInvoice({
      workspaceId: workspace._id.toString(),
      workspace,
      plan,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      currency,
      baseAmount,
      discountAmount,
      taxableAmount,
      gstRate: tax.gstRate,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalAmount: amount,
      paymentGateway: 'stripe',
      paymentId: dto.paymentIntentId,
      status: 'paid',
      couponCode: appliedCouponCode,
      paymentMethodUsed: stripePaymentMethodLabel,
      notes: isUpgrade
        ? `Stripe in-app payment: ${plan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
        : isExtension
          ? `Stripe in-app payment: ${plan.toUpperCase()} Renewal (+30 days extension)`
          : `In-app payment confirmed via Stripe PaymentIntent for ${plan.toUpperCase()} plan`,
    });

    return {
      success: true,
      transactionId: dto.paymentIntentId,
      invoiceNumber,
      plan,
      amount,
      currency,
      message:
        periodMsg ||
        `Payment of ${formatCurrencyAmount(amount, currency)} successfully confirmed via Stripe! Workspace active on ${plan.toUpperCase()} plan.`,
    };
  }

  /**
   * Create Stripe Checkout Session
   */
  async createStripeCheckoutSession(
    workspaceId: string,
    plan: string = 'growth',
    billingDetails?: Record<string, any>,
  ): Promise<{ checkoutUrl: string; sessionId: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    this.assertPlanTransitionAllowed(workspace, plan);

    if (billingDetails && Object.keys(billingDetails).length > 0) {
      workspace.billingDetails = {
        ...(workspace.billingDetails || {}),
        ...billingDetails,
      };
      await workspace.save();
    }

    const currency = normalizeCurrency(workspace.currency || 'USD');
    const resolved = await this.resolvePlanPrice(plan, currency, 'monthly');
    const tax = this.calculateTaxBreakdown(resolved.amount, currency, workspace);
    const priceAmountMinor = toMinorUnits(tax.totalAmount, currency);

    const apiKey = (env as any).STRIPE_SECRET_KEY || env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    if (isMock) {
      this.logger.log(`[BillingService] Mock Stripe Checkout session generated for workspace ${workspaceId} in ${currency}`);
      return {
        checkoutUrl: `https://checkout.stripe.com/c/pay/mock_session_${Date.now()}`,
        sessionId: `cs_mock_${Date.now()}`,
      };
    }

    try {
      const stripe = this.createStripeClient(apiKey);
      const customerId = await this.ensureStripeCustomer(stripe, workspace);

      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        payment_method_types: ['card'],
        mode: 'subscription',
        line_items: [
          {
            price_data: {
              currency: currency.toLowerCase(),
              product_data: {
                name: `NotifyIQ ${plan.toUpperCase()} Plan Subscription`,
                description: 'WhatsApp API Reseller & AI Automation Suite',
              },
              unit_amount: priceAmountMinor,
              recurring: { interval: 'month' },
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.FRONTEND_URL || env.CLIENT_URL || 'http://localhost:5173'}/billing?session_id={CHECKOUT_SESSION_ID}&success=true`,
        cancel_url: `${process.env.FRONTEND_URL || env.CLIENT_URL || 'http://localhost:5173'}/billing?canceled=true`,
        metadata: {
          workspaceId,
          plan,
          currency,
          companyName: workspace.billingDetails?.companyName || workspace.name || '',
          billingEmail: workspace.billingDetails?.billingEmail || '',
          taxId: workspace.billingDetails?.taxId || '',
          phone: workspace.billingDetails?.phone || '',
          address: `${workspace.billingDetails?.addressLine1 || ''} ${workspace.billingDetails?.city || ''} ${workspace.billingDetails?.country || ''}`.trim(),
        },
      });

      return {
        checkoutUrl: session.url || '',
        sessionId: session.id,
      };
    } catch (err: any) {
      this.logger.error(`[BillingService] Stripe Checkout creation error: ${err.message}`);
      throw new BadRequestException(err.message);
    }
  }

  /**
   * Create Razorpay Order using the workspace's authoritative currency and tax jurisdiction
   */
  async createRazorpayOrder(
    workspaceId: string,
    amount?: number,
    plan: string = 'growth',
  ): Promise<{ orderId: string; amount: number; currency: string; keyId: string; gstAmount: number }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const currency = normalizeCurrency(workspace.currency || 'INR');
    if (!isRazorpayCurrencySupported(currency)) {
      throw new BadRequestException(
        `Razorpay does not support currency '${currency}'. Please use Stripe for ${currency} checkout.`,
      );
    }

    const baseAmount =
      amount !== undefined && amount !== null
        ? amount
        : (await this.resolvePlanPrice(plan, currency, 'monthly')).amount;

    const tax = this.calculateTaxBreakdown(baseAmount, currency, workspace);
    const gstAmount = tax.gstAmount;
    const totalAmountMinor = toMinorUnits(tax.totalAmount, currency);

    const keyId = env.RAZORPAY_KEY_ID;
    const keySecret = env.RAZORPAY_KEY_SECRET;
    const isMock = process.env.MOCK_SERVICES === 'true' || !keyId || !keySecret;

    if (isMock) {
      this.logger.log(`[BillingService] Mock Razorpay Order created for workspace ${workspaceId} in ${currency}`);
      return {
        orderId: `order_mock_${Date.now()}`,
        amount: totalAmountMinor,
        currency,
        keyId: keyId || 'rzp_test_mockkey123',
        gstAmount,
      };
    }

    try {
      const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const order = await razorpay.orders.create({
        amount: totalAmountMinor,
        currency,
        receipt: `rcpt_${Date.now()}`,
        notes: { workspaceId, plan, currency, hsn: '998314', gstRate: tax.gstRate, purpose: 'subscription_payment' },
      });

      return {
        orderId: order.id,
        amount: totalAmountMinor,
        currency,
        keyId,
        gstAmount,
      };
    } catch (err: any) {
      this.logger.error(`[BillingService] Razorpay Order creation error: ${err.message}`);
      throw new BadRequestException(err.message);
    }
  }

  /**
   * Handle Razorpay webhooks for token lifecycle and subscription/payment lifecycle
   */
  async handleRazorpayWebhook(event: string, payload: any, headerEventId?: string): Promise<void> {
    this.logger.log(`[BillingService] Processing Razorpay Webhook: ${event}`);

    const tokenEntity = payload?.token?.entity;
    const paymentEntity = payload?.payment?.entity;
    const subscriptionEntity = payload?.subscription?.entity;
    const refundEntity = payload?.refund?.entity;

    const eventId =
      headerEventId ||
      payload?.event_id ||
      tokenEntity?.id ||
      refundEntity?.id ||
      paymentEntity?.id ||
      subscriptionEntity?.id ||
      `rzp_${Date.now()}`;

    const idempotencyKey =
      headerEventId ||
      payload?.event_id ||
      `${event}_${paymentEntity?.id || tokenEntity?.id || refundEntity?.id || subscriptionEntity?.id || Date.now()}`;

    const notes =
      subscriptionEntity?.notes ||
      paymentEntity?.notes ||
      tokenEntity?.notes ||
      refundEntity?.notes ||
      {};
    const customerId =
      tokenEntity?.customer_id || paymentEntity?.customer_id || subscriptionEntity?.customer_id;

    let workspace: WorkspaceDocument | null = null;
    if (notes.workspaceId) {
      workspace = await this.workspaceModel.findById(notes.workspaceId);
    }
    if (!workspace && customerId) {
      workspace = await this.workspaceModel.findOne({ razorpayCustomerId: customerId });
    }
    if (!workspace) {
      this.logger.warn(`[BillingService] Razorpay webhook ${event} could not resolve workspace.`);
      return;
    }

    const workspaceId = workspace._id.toString();

    // Idempotency check by composite event key
    const existingLog = await this.auditLogModel.findOne({
      workspaceId,
      $or: [
        { 'details.idempotencyKey': idempotencyKey },
        { 'details.eventId': idempotencyKey },
        ...(headerEventId ? [{ 'details.eventId': headerEventId }] : []),
      ],
    });
    if (existingLog) {
      this.logger.log(`[BillingService] Razorpay event ${idempotencyKey} (${event}) already processed. Skipping.`);
      return;
    }

    switch (event) {
      case 'token.confirmed': {
        if (tokenEntity?.id) {
          const isUpi = tokenEntity.method === 'upi';
          const upiVpa =
            tokenEntity.vpa?.address ||
            (tokenEntity.vpa?.username && tokenEntity.vpa?.handle
              ? `${tokenEntity.vpa.username}@${tokenEntity.vpa.handle}`
              : undefined);
          const card = tokenEntity.card || {};

          this.upsertPaymentMethod(
            workspace,
            {
              id: `pm_rzp_${tokenEntity.id}`,
              gateway: 'razorpay',
              type: isUpi ? 'upi' : 'card',
              brand: isUpi ? 'UPI' : card.network || card.issuer || 'Card',
              last4: card.last4 || '',
              expiryMonth: card.expiry_month ? String(card.expiry_month).padStart(2, '0') : '',
              expiryYear: card.expiry_year ? String(card.expiry_year).slice(-2) : '',
              upiId: upiVpa || '',
              holderName: card.name || workspace.billingDetails?.companyName || workspace.name,
              razorpayTokenId: tokenEntity.id,
              razorpayCustomerId: tokenEntity.customer_id || workspace.razorpayCustomerId || undefined,
              tokenStatus: 'active',
            },
            notes.isDefault === 'true',
          );
          if (customerId && !workspace.razorpayCustomerId) {
            workspace.razorpayCustomerId = customerId;
          }
          await workspace.save();

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_added',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              paymentGateway: 'Razorpay',
              razorpayTokenId: tokenEntity.id,
              method: tokenEntity.method,
              brand: card.network || (isUpi ? 'UPI' : 'Card'),
              last4: card.last4 || undefined,
              mode: 'webhook_token_confirmed',
            },
          });
        }
        break;
      }

      case 'token.rejected':
      case 'token.paused':
      case 'token.cancelled': {
        if (tokenEntity?.id) {
          const methods = workspace.paymentMethods || [];
          if (event === 'token.cancelled') {
            workspace.paymentMethods = methods.filter(
              (m) => m.razorpayTokenId !== tokenEntity.id && m.id !== `pm_rzp_${tokenEntity.id}`,
            );
          } else {
            const target = methods.find(
              (m) => m.razorpayTokenId === tokenEntity.id || m.id === `pm_rzp_${tokenEntity.id}`,
            );
            if (target) {
              target.tokenStatus = 'failed';
            }
          }
          workspace.markModified?.('paymentMethods');
          await workspace.save();

          await this.auditLogModel.create({
            workspaceId,
            action: event === 'token.cancelled' ? 'billing.payment_method_removed' : 'billing.payment_method_failed',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              paymentGateway: 'Razorpay',
              razorpayTokenId: tokenEntity.id,
              event,
            },
          });
        }
        break;
      }

      case 'payment.authorized': {
        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_authorized',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            transactionId: paymentEntity?.id || eventId,
            paymentGateway: 'Razorpay',
            amount: paymentEntity?.amount ? paymentEntity.amount / 100 : undefined,
            purpose: notes.purpose || 'subscription_payment',
            event,
          },
        });
        break;
      }

      case 'subscription.activated':
      case 'subscription.charged':
      case 'payment.captured': {
        // Ignore ₹1 card tokenization verifications for subscription upgrades — record token & refund
        if (event === 'payment.captured' && notes.purpose === 'tokenize_card') {
          if (paymentEntity?.token_id) {
            this.upsertPaymentMethod(
              workspace,
              {
                id: `pm_rzp_${paymentEntity.token_id}`,
                gateway: 'razorpay',
                type: paymentEntity.method === 'upi' ? 'upi' : 'card',
                brand: paymentEntity.card?.network || 'Card',
                last4: paymentEntity.card?.last4 || '',
                expiryMonth: paymentEntity.card?.expiry_month
                  ? String(paymentEntity.card.expiry_month).padStart(2, '0')
                  : '',
                expiryYear: paymentEntity.card?.expiry_year
                  ? String(paymentEntity.card.expiry_year).slice(-2)
                  : '',
                upiId: paymentEntity.vpa || '',
                holderName: paymentEntity.card?.name || workspace.name,
                razorpayTokenId: paymentEntity.token_id,
                razorpayCustomerId: customerId || workspace.razorpayCustomerId || undefined,
                tokenStatus: 'active',
              },
              notes.isDefault === 'true',
            );
            await workspace.save();
          }

          const keyId = env.RAZORPAY_KEY_ID;
          const keySecret = env.RAZORPAY_KEY_SECRET;
          const isMock = process.env.MOCK_SERVICES === 'true';
          if (!isMock && keyId && keySecret && paymentEntity?.id) {
            try {
              const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
              await razorpay.payments.refund(paymentEntity.id, {
                amount: 100,
                notes: { reason: 'card_tokenization_verification_refund' },
              });
            } catch (refErr: any) {
              this.logger.warn(`[BillingService] Failed to auto-refund ₹1 tokenization payment ${paymentEntity.id}: ${refErr.message}`);
            }
          }

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_added',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              idempotencyKey,
              transactionId: paymentEntity?.id || eventId,
              paymentGateway: 'Razorpay',
              razorpayTokenId: paymentEntity?.token_id || null,
              mode: 'webhook_tokenize_capture',
            },
          });
          return;
        }

        const txnId = paymentEntity?.id || subscriptionEntity?.id || eventId;
        const alreadyLoggedTxn = await this.auditLogModel.findOne({
          workspaceId,
          action: 'billing.payment_succeeded',
          'details.transactionId': txnId,
        });
        if (alreadyLoggedTxn) {
          this.logger.log(`[BillingService] Razorpay transaction ${txnId} already recorded. Skipping duplicate invoice.`);
          return;
        }

        if (paymentEntity?.token_id && (paymentEntity?.card || paymentEntity?.vpa)) {
          this.upsertPaymentMethod(workspace, {
            id: `pm_rzp_${paymentEntity.token_id}`,
            gateway: 'razorpay',
            type: paymentEntity.method === 'upi' ? 'upi' : 'card',
            brand: paymentEntity.card?.network || (paymentEntity.method === 'upi' ? 'UPI' : 'Card'),
            last4: paymentEntity.card?.last4 || '',
            expiryMonth: paymentEntity.card?.expiry_month
              ? String(paymentEntity.card.expiry_month).padStart(2, '0')
              : '',
            expiryYear: paymentEntity.card?.expiry_year
              ? String(paymentEntity.card.expiry_year).slice(-2)
              : '',
            upiId: paymentEntity.vpa || '',
            holderName: paymentEntity.card?.name || workspace.name,
            razorpayTokenId: paymentEntity.token_id,
            razorpayCustomerId: customerId || workspace.razorpayCustomerId || undefined,
            tokenStatus: 'active',
          });
        }

        const targetPlan = notes.plan || (workspace.plan && workspace.plan !== 'free' ? workspace.plan : 'growth');
        const webhookCurrency = normalizeCurrency(
          paymentEntity?.currency || notes.currency || workspace.currency || 'INR',
        );
        const rawRazorpayAmount = subscriptionEntity?.charge_amount || paymentEntity?.amount;
        let razorpayAmount: number;
        if (rawRazorpayAmount !== undefined && rawRazorpayAmount !== null) {
          razorpayAmount = fromMinorUnits(Number(rawRazorpayAmount), webhookCurrency);
        } else {
          const resolved = await this.resolvePlanPrice(targetPlan, webhookCurrency, 'monthly');
          razorpayAmount = this.calculateTaxBreakdown(resolved.amount, webhookCurrency, workspace).totalAmount;
        }
        const isDomesticIndia = isIndianTaxJurisdiction(workspace.billingDetails?.country, webhookCurrency);
        const rzpBase = isDomesticIndia ? Math.round((razorpayAmount / 1.18) * 100) / 100 : razorpayAmount;
        const rzpTax = this.calculateTaxBreakdown(rzpBase, webhookCurrency, workspace);

        const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays } =
          await this.calculateSubscriptionPeriod(workspaceId, targetPlan);

        workspace.plan = targetPlan;
        workspace.active = true;
        workspace.subscriptionStatus = 'active';
        workspace.currentPeriodStart = periodStart;
        workspace.currentPeriodEnd = periodEnd;
        if (subscriptionEntity?.id) workspace.razorpaySubscriptionId = subscriptionEntity.id;
        await workspace.save();

        await this.createDedicatedInvoice({
          workspaceId,
          workspace,
          plan: targetPlan,
          billingPeriodStart: periodStart,
          billingPeriodEnd: periodEnd,
          currency: webhookCurrency,
          baseAmount: rzpBase,
          taxableAmount: rzpBase,
          gstRate: rzpTax.gstRate,
          cgstAmount: rzpTax.cgstAmount,
          sgstAmount: rzpTax.sgstAmount,
          igstAmount: rzpTax.igstAmount,
          totalAmount: razorpayAmount,
          paymentGateway: 'razorpay',
          paymentId: txnId,
          orderId: paymentEntity?.order_id || null,
          status: 'paid',
          notes: isUpgrade
            ? `Razorpay webhook: ${targetPlan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
            : isExtension
              ? `Razorpay webhook: ${targetPlan.toUpperCase()} Renewal (+30 days extension)`
              : 'Invoice generated via Razorpay Webhook',
        });
        break;
      }

      case 'subscription.pending':
      case 'subscription.halted':
      case 'payment.failed': {
        if (event === 'payment.failed' && notes.purpose === 'tokenize_card') {
          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_failed',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              transactionId: paymentEntity?.id || eventId,
              paymentGateway: 'Razorpay',
              error: paymentEntity?.error_description || 'Card verification failed',
              event,
            },
          });
          return;
        }

        workspace.plan = 'free';
        workspace.subscriptionStatus = event === 'subscription.halted' ? 'canceled' : 'past_due';
        await workspace.save();

        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_failed',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            transactionId: paymentEntity?.id || eventId,
            paymentGateway: 'Razorpay',
            event,
            notes: paymentEntity?.error_description || 'Subscription payment failed or halted.',
          },
        });
        break;
      }

      case 'refund.processed': {
        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_refunded',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            idempotencyKey,
            refundId: refundEntity?.id || eventId,
            paymentId: refundEntity?.payment_id,
            paymentGateway: 'Razorpay',
            amount: refundEntity?.amount ? refundEntity.amount / 100 : undefined,
            currency: 'INR',
            event,
          },
        });
        break;
      }

      case 'subscription.cancelled': {
        workspace.plan = 'free';
        workspace.subscriptionStatus = 'canceled';
        workspace.cancelAtPeriodEnd = true;
        await workspace.save();

        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.subscription_canceled',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            idempotencyKey,
            paymentGateway: 'Razorpay',
            subscriptionId: subscriptionEntity?.id,
            status: 'canceled',
            event,
          },
        });
        break;
      }

      case 'subscription.paused': {
        workspace.subscriptionStatus = 'paused';
        await workspace.save();
        break;
      }

      case 'subscription.resumed': {
        workspace.subscriptionStatus = 'active';
        await workspace.save();
        break;
      }
    }
  }

  /**
   * Handle Stripe webhooks for SetupIntents, PaymentMethods, PaymentIntents, Checkout Sessions, and Subscriptions
   */
  async handleStripeWebhook(event: string, payload: any): Promise<void> {
    this.logger.log(`[BillingService] Processing Stripe Webhook: ${event}`);

    const eventId = payload.id || `stripe_${Date.now()}`;
    const dataObject = payload.data?.object || {};
    const metadata = dataObject?.metadata || {};
    const customerId =
      typeof dataObject.customer === 'string' ? dataObject.customer : dataObject.customer?.id;

    let workspace: WorkspaceDocument | null = null;
    if (metadata.workspaceId) {
      workspace = await this.workspaceModel.findById(metadata.workspaceId);
    }
    if (!workspace && customerId) {
      workspace = await this.workspaceModel.findOne({ stripeCustomerId: customerId });
    }
    if (!workspace && event === 'payment_method.detached' && dataObject.id) {
      workspace = await this.workspaceModel.findOne({ 'paymentMethods.stripePaymentMethodId': dataObject.id });
    }
    if (!workspace) {
      this.logger.warn(`[BillingService] Stripe webhook ${event} could not resolve workspace.`);
      return;
    }

    const workspaceId = workspace._id.toString();

    // Idempotency check by eventId
    const existingLog = await this.auditLogModel.findOne({
      workspaceId,
      'details.eventId': eventId,
    });
    if (existingLog) {
      this.logger.log(`[BillingService] Stripe event ${eventId} (${event}) already processed. Skipping.`);
      return;
    }

    const resolveStripePaymentMethod = async (pmOrId: any): Promise<any | null> => {
      if (!pmOrId) return null;
      if (typeof pmOrId === 'object' && pmOrId.id) return pmOrId;
      if (typeof pmOrId === 'string' && env.STRIPE_API_KEY && process.env.MOCK_SERVICES !== 'true') {
        try {
          const stripe = this.createStripeClient(env.STRIPE_API_KEY);
          return await stripe.paymentMethods.retrieve(pmOrId);
        } catch (err: any) {
          this.logger.warn(`[BillingService] Could not expand Stripe PM ${pmOrId}: ${err.message}`);
        }
      }
      return null;
    };

    switch (event) {
      case 'setup_intent.succeeded': {
        const expandedPm = await resolveStripePaymentMethod(dataObject.payment_method);
        const pmId = expandedPm?.id || (typeof dataObject.payment_method === 'string' ? dataObject.payment_method : undefined);
        if (pmId) {
          const card = expandedPm?.card || {};
          const brandName = card.brand
            ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
            : 'Card';

          this.upsertPaymentMethod(
            workspace,
            {
              id: pmId,
              gateway: 'stripe',
              type: 'card',
              brand: brandName,
              last4: card.last4 || '****',
              expiryMonth: card.exp_month ? String(card.exp_month).padStart(2, '0') : '12',
              expiryYear: card.exp_year ? String(card.exp_year).slice(-2) : '28',
              holderName: expandedPm?.billing_details?.name || workspace.billingDetails?.companyName || workspace.name,
              stripePaymentMethodId: pmId,
              stripeSetupIntentId: dataObject.id,
              tokenStatus: 'active',
            },
            metadata.isDefault === 'true',
          );
          if (customerId && !workspace.stripeCustomerId) {
            workspace.stripeCustomerId = customerId;
          }
          await workspace.save();

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_added',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              setupIntentId: dataObject.id,
              stripePaymentMethodId: pmId,
              paymentGateway: 'Stripe',
              brand: brandName,
              last4: card.last4,
              mode: 'webhook_setup_intent',
            },
          });
        }
        break;
      }

      case 'setup_intent.setup_failed': {
        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_method_failed',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            setupIntentId: dataObject.id,
            paymentGateway: 'Stripe',
            error: dataObject.last_setup_error?.message || 'SetupIntent authentication failed',
            event,
          },
        });
        break;
      }

      case 'payment_method.attached': {
        if (dataObject.id && dataObject.card) {
          const card = dataObject.card;
          const brandName = card.brand
            ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
            : 'Card';

          this.upsertPaymentMethod(workspace, {
            id: dataObject.id,
            gateway: 'stripe',
            type: 'card',
            brand: brandName,
            last4: card.last4 || '4242',
            expiryMonth: String(card.exp_month || '12').padStart(2, '0'),
            expiryYear: String(card.exp_year || '28').slice(-2),
            holderName: dataObject.billing_details?.name || workspace.billingDetails?.companyName || workspace.name,
            stripePaymentMethodId: dataObject.id,
            tokenStatus: 'active',
          });
          await workspace.save();

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_added',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              stripePaymentMethodId: dataObject.id,
              paymentGateway: 'Stripe',
              brand: brandName,
              last4: card.last4,
              mode: 'webhook_payment_method_attached',
            },
          });
        }
        break;
      }

      case 'payment_method.updated':
      case 'payment_method.automatically_updated': {
        if (dataObject.id && dataObject.card) {
          const card = dataObject.card;
          const brandName = card.brand
            ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
            : 'Card';
          const target = (workspace.paymentMethods || []).find(
            (m) => m.stripePaymentMethodId === dataObject.id || m.id === dataObject.id,
          );
          if (target) {
            target.brand = brandName;
            target.last4 = card.last4 || target.last4;
            target.expiryMonth = String(card.exp_month || target.expiryMonth || '12').padStart(2, '0');
            target.expiryYear = String(card.exp_year || target.expiryYear || '28').slice(-2);
            workspace.markModified?.('paymentMethods');
            await workspace.save();
          }

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_updated',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              stripePaymentMethodId: dataObject.id,
              paymentGateway: 'Stripe',
              brand: brandName,
              last4: card.last4,
            },
          });
        }
        break;
      }

      case 'payment_method.detached': {
        if (dataObject.id) {
          const remaining = (workspace.paymentMethods || []).filter(
            (m) => m.stripePaymentMethodId !== dataObject.id && m.id !== dataObject.id,
          );
          if (remaining.length > 0 && !remaining.some((m) => m.isDefault)) {
            remaining[0].isDefault = true;
          }
          workspace.paymentMethods = remaining;
          workspace.markModified?.('paymentMethods');
          await workspace.save();

          await this.auditLogModel.create({
            workspaceId,
            action: 'billing.payment_method_removed',
            resource: 'Workspace',
            resourceId: workspaceId,
            details: {
              eventId,
              stripePaymentMethodId: dataObject.id,
              paymentGateway: 'Stripe',
            },
          });
        }
        break;
      }

      case 'payment_intent.succeeded': {
        const txnId = dataObject.id || eventId;
        const expandedPm = await resolveStripePaymentMethod(dataObject.payment_method);
        if (expandedPm?.card && metadata.savePaymentMethod !== 'false') {
          const card = expandedPm.card;
          const brandName = card.brand
            ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1)
            : 'Card';
          this.upsertPaymentMethod(workspace, {
            id: expandedPm.id,
            gateway: 'stripe',
            type: 'card',
            brand: brandName,
            last4: card.last4 || '4242',
            expiryMonth: String(card.exp_month || '12').padStart(2, '0'),
            expiryYear: String(card.exp_year || '28').slice(-2),
            holderName: expandedPm.billing_details?.name || workspace.name,
            stripePaymentMethodId: expandedPm.id,
            tokenStatus: 'active',
          });
        }

        const targetPlan = metadata.plan || (workspace.plan && workspace.plan !== 'free' ? workspace.plan : 'growth');
        const webhookCurrency = normalizeCurrency(
          dataObject.currency || metadata.currency || workspace.currency || 'USD',
        );
        const rawAmount = dataObject.amount_received || dataObject.amount;
        let stripeAmount: number;
        if (rawAmount !== undefined && rawAmount !== null) {
          stripeAmount = fromMinorUnits(Number(rawAmount), webhookCurrency);
        } else {
          const resolved = await this.resolvePlanPrice(targetPlan, webhookCurrency, 'monthly');
          stripeAmount = this.calculateTaxBreakdown(resolved.amount, webhookCurrency, workspace).totalAmount;
        }
        const isDomesticIndia = isIndianTaxJurisdiction(workspace.billingDetails?.country, webhookCurrency);
        const stripeTaxableBase = isDomesticIndia
          ? Math.round((stripeAmount / 1.18) * 100) / 100
          : stripeAmount;
        const stripeTax = this.calculateTaxBreakdown(stripeTaxableBase, webhookCurrency, workspace);

        const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays } =
          await this.calculateSubscriptionPeriod(workspaceId, targetPlan);

        workspace.plan = targetPlan;
        workspace.active = true;
        workspace.subscriptionStatus = 'active';
        workspace.currentPeriodStart = periodStart;
        workspace.currentPeriodEnd = periodEnd;
        workspace.cancelAtPeriodEnd = false;
        if (customerId) workspace.stripeCustomerId = customerId;
        await workspace.save();

        await this.createDedicatedInvoice({
          workspaceId,
          workspace,
          plan: targetPlan,
          billingPeriodStart: periodStart,
          billingPeriodEnd: periodEnd,
          currency: webhookCurrency,
          baseAmount: stripeTaxableBase,
          taxableAmount: stripeTaxableBase,
          gstRate: stripeTax.gstRate,
          cgstAmount: stripeTax.cgstAmount,
          sgstAmount: stripeTax.sgstAmount,
          igstAmount: stripeTax.igstAmount,
          totalAmount: stripeAmount,
          paymentGateway: 'stripe',
          paymentId: txnId,
          orderId: eventId,
          status: 'paid',
          notes: isUpgrade
            ? `Stripe webhook: ${targetPlan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
            : isExtension
              ? `Stripe webhook: ${targetPlan.toUpperCase()} Renewal (+30 days extension)`
              : 'Payment captured via Stripe PaymentIntent Webhook',
        });
        break;
      }

      case 'checkout.session.completed':
      case 'customer.subscription.created':
      case 'invoice.payment_succeeded': {
        const txnId = dataObject.payment_intent || dataObject.id || eventId;
        const targetPlan = metadata.plan || (workspace.plan && workspace.plan !== 'free' ? workspace.plan : 'growth');
        const webhookCurrency = normalizeCurrency(
          dataObject.currency || metadata.currency || workspace.currency || 'USD',
        );

        const rawStripeAmount = dataObject.amount_paid || dataObject.amount_total;
        let stripeAmount: number;
        if (rawStripeAmount !== undefined && rawStripeAmount !== null) {
          stripeAmount = fromMinorUnits(Number(rawStripeAmount), webhookCurrency);
        } else {
          const resolved = await this.resolvePlanPrice(targetPlan, webhookCurrency, 'monthly');
          stripeAmount = this.calculateTaxBreakdown(resolved.amount, webhookCurrency, workspace).totalAmount;
        }
        const isDomesticIndia = isIndianTaxJurisdiction(workspace.billingDetails?.country, webhookCurrency);
        const stripeTaxableBase = isDomesticIndia
          ? Math.round((stripeAmount / 1.18) * 100) / 100
          : stripeAmount;
        const stripeTax = this.calculateTaxBreakdown(stripeTaxableBase, webhookCurrency, workspace);

        const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays } =
          await this.calculateSubscriptionPeriod(workspaceId, targetPlan);

        workspace.plan = targetPlan;
        workspace.active = true;
        workspace.subscriptionStatus = 'active';
        workspace.currentPeriodStart = periodStart;
        workspace.currentPeriodEnd = periodEnd;
        if (customerId) workspace.stripeCustomerId = customerId;
        if (dataObject.subscription) {
          workspace.stripeSubscriptionId =
            typeof dataObject.subscription === 'string'
              ? dataObject.subscription
              : dataObject.subscription.id;
        }
        await workspace.save();

        await this.createDedicatedInvoice({
          workspaceId,
          workspace,
          plan: targetPlan,
          billingPeriodStart: periodStart,
          billingPeriodEnd: periodEnd,
          currency: webhookCurrency,
          baseAmount: stripeTaxableBase,
          taxableAmount: stripeTaxableBase,
          gstRate: stripeTax.gstRate,
          cgstAmount: stripeTax.cgstAmount,
          sgstAmount: stripeTax.sgstAmount,
          igstAmount: stripeTax.igstAmount,
          totalAmount: stripeAmount,
          paymentGateway: 'stripe',
          paymentId: txnId,
          orderId: dataObject.id || eventId,
          status: 'paid',
          notes: isUpgrade
            ? `Stripe webhook: ${targetPlan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
            : isExtension
              ? `Stripe webhook: ${targetPlan.toUpperCase()} Renewal (+30 days extension)`
              : 'Invoice generated via Stripe Webhook',
        });
        break;
      }

      case 'customer.subscription.updated': {
        workspace.subscriptionStatus = dataObject.status || workspace.subscriptionStatus;
        workspace.cancelAtPeriodEnd = Boolean(dataObject.cancel_at_period_end);
        if (dataObject.current_period_end) {
          workspace.currentPeriodEnd = new Date(dataObject.current_period_end * 1000);
        }
        if (dataObject.current_period_start) {
          workspace.currentPeriodStart = new Date(dataObject.current_period_start * 1000);
        }
        if (metadata.plan) {
          workspace.plan = metadata.plan;
        }
        await workspace.save();
        break;
      }

      case 'payment_intent.payment_failed':
      case 'customer.subscription.deleted':
      case 'invoice.payment_failed': {
        workspace.plan = 'free';
        workspace.subscriptionStatus = event === 'customer.subscription.deleted' ? 'canceled' : 'past_due';
        await workspace.save();

        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_failed',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            transactionId: dataObject.id || eventId,
            paymentGateway: 'Stripe',
            event,
            notes: dataObject.last_payment_error?.message || 'Stripe subscription canceled or payment failed.',
          },
        });
        break;
      }

      case 'charge.refunded': {
        await this.auditLogModel.create({
          workspaceId,
          action: 'billing.payment_refunded',
          resource: 'Workspace',
          resourceId: workspaceId,
          details: {
            eventId,
            transactionId: dataObject.payment_intent || dataObject.id || eventId,
            paymentGateway: 'Stripe',
            amount: dataObject.amount_refunded ? dataObject.amount_refunded / 100 : undefined,
            currency: dataObject.currency?.toUpperCase() || 'USD',
            event,
          },
        });
        break;
      }
    }
  }

  async calculateWholesaleUsage(agencyWorkspaceId: string): Promise<any> {
    const agency = await this.workspaceModel.findById(agencyWorkspaceId);
    if (!agency) throw new NotFoundException('Agency workspace not found');

    const childWorkspaces = await this.workspaceModel.find({ 'whitelabel.parentAgencyId': agencyWorkspaceId });
    const childWorkspaceIds = childWorkspaces.map((ws) => ws._id.toString());

    const billingPeriodStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const billingPeriodEnd = new Date();

    const messageCount = await this.messageModel.countDocuments({
      workspaceId: { $in: childWorkspaceIds as any },
      direction: 'outbound',
      createdAt: { $gte: billingPeriodStart, $lte: billingPeriodEnd },
    });

    const wholesaleRate = 0.002;
    const totalCost = messageCount * wholesaleRate;

    return {
      agencyWorkspaceId,
      agencyName: agency.name,
      subAccountsCount: childWorkspaces.length,
      subAccountsList: childWorkspaces.map((ws) => ({ id: ws._id, name: ws.name, slug: ws.slug })),
      billingPeriod: {
        start: billingPeriodStart,
        end: billingPeriodEnd,
      },
      usageStats: {
        totalOutboundMessages: messageCount,
        wholesaleRate,
        totalCost,
      },
    };
  }

  /**
   * Retrieves comprehensive workspace usage metrics:
   * 1. Meta WhatsApp 1,000 Free Service Conversations accounting (WABA monthly free tier)
   * 2. Outbound, Inbound, and Template WhatsApp message dispatch volumes
   * 3. Accrued wholesale messaging costs (for reseller/agency tiers)
   * 4. AI plan limits and active subscription metadata
   */
  async getWorkspaceUsageMetrics(workspaceId: string): Promise<{
    metaFreeTier: {
      freeTierLimit: number;
      usedConversations: number;
      usedFreeConversations: number;
      remainingFreeConversations: number;
      paidConversations: number;
      percentUsed: number;
    };
    messaging: {
      totalOutbound: number;
      totalInbound: number;
      templateMessages: number;
      totalMessages: number;
      wholesaleRate: number;
      accruedWholesaleCost: number;
    };
    wholesale: {
      isAgency: boolean;
      subAccountsCount: number;
      accruedCost: number;
      currency: string;
    };
    subscription: {
      plan: string;
      subscriptionStatus: string;
      currentPeriodStart: Date | null;
      currentPeriodEnd: Date | null;
      cancelAtPeriodEnd: boolean;
    };
    billingPeriod: {
      startOfMonth: Date;
      endOfMonth: Date;
    };
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const endOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));

    let wsObjectId: any = workspaceId;
    try {
      if (typeof workspaceId === 'string' && Types.ObjectId.isValid(workspaceId)) {
        wsObjectId = new Types.ObjectId(workspaceId);
      }
    } catch {
      wsObjectId = workspaceId;
    }

    const matchFilter = {
      $or: [{ workspaceId: wsObjectId }, { workspaceId: String(workspaceId) }],
      createdAt: { $gte: startOfMonth },
    };

    // 1. Meta WhatsApp 1,000 Free Monthly Service Conversations
    // Customer-initiated conversations active in this calendar month
    const totalServiceConversations = await this.conversationModel.countDocuments({
      $or: [{ workspaceId: wsObjectId }, { workspaceId: String(workspaceId) }],
      lastInboundAt: { $gte: startOfMonth },
    });

    const freeTierLimit = 1000;
    const usedConversations = totalServiceConversations;
    const usedFreeConversations = Math.min(usedConversations, freeTierLimit);
    const remainingFreeConversations = Math.max(0, freeTierLimit - usedConversations);
    const paidConversations = Math.max(0, usedConversations - freeTierLimit);
    const percentUsed = Math.min(100, Number(((usedFreeConversations / freeTierLimit) * 100).toFixed(1)));

    // 2. Messaging counts in current calendar month
    const [outboundCount, inboundCount, templateCount] = await Promise.all([
      this.messageModel.countDocuments({ ...matchFilter, direction: 'outbound' }),
      this.messageModel.countDocuments({ ...matchFilter, direction: 'inbound' }),
      this.messageModel.countDocuments({ ...matchFilter, type: 'template' }),
    ]);

    const wholesaleRate = 0.002;
    const accruedWholesaleCost = Number((outboundCount * wholesaleRate).toFixed(2));

    // 3. Wholesale info for agency accounts
    let subAccountsCount = 0;
    let agencyAccruedCost = accruedWholesaleCost;
    const isAgency = Boolean((workspace as any).whitelabel?.isAgency);
    if (isAgency) {
      try {
        const wholesaleData = await this.calculateWholesaleUsage(workspaceId);
        subAccountsCount = wholesaleData.subAccountsCount || 0;
        agencyAccruedCost = wholesaleData.usageStats?.totalCost || 0;
      } catch (err: any) {
        this.logger.warn(`[BillingService] Wholesale usage query warning: ${err.message}`);
      }
    }

    return {
      metaFreeTier: {
        freeTierLimit,
        usedConversations,
        usedFreeConversations,
        remainingFreeConversations,
        paidConversations,
        percentUsed,
      },
      messaging: {
        totalOutbound: outboundCount,
        totalInbound: inboundCount,
        templateMessages: templateCount,
        totalMessages: outboundCount + inboundCount,
        wholesaleRate,
        accruedWholesaleCost,
      },
      wholesale: {
        isAgency,
        subAccountsCount,
        accruedCost: agencyAccruedCost,
        currency: workspace.currency || 'USD',
      },
      subscription: {
        plan: workspace.plan || 'free',
        subscriptionStatus: workspace.subscriptionStatus || 'active',
        currentPeriodStart: workspace.currentPeriodStart || null,
        currentPeriodEnd: workspace.currentPeriodEnd || null,
        cancelAtPeriodEnd: Boolean(workspace.cancelAtPeriodEnd),
      },
      billingPeriod: {
        startOfMonth,
        endOfMonth,
      },
    };
  }

  async getInvoices(workspaceId: string): Promise<any[]> {
    if (this.invoiceModel) {
      const invoices = await this.invoiceModel
        .find({ workspaceId })
        .sort({ createdAt: -1 })
        .lean()
        .exec();

      if (invoices && invoices.length > 0) {
        return invoices;
      }
    }

    return this.auditLogModel
      .find({
        workspaceId,
        action: { $in: ['billing.payment_succeeded', 'billing.payment_refunded'] },
      })
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * Retrieve workspace currency, billing details, and sanitized payment methods
   */
  async getBillingSettings(workspaceId: string): Promise<{
    currency: string;
    plan: string;
    subscriptionStatus: string;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: Date | null;
    stripeCustomerId: string | null;
    razorpayCustomerId: string | null;
    billingDetails: any;
    paymentMethods: any[];
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    return {
      currency: workspace.currency || 'INR',
      plan: workspace.plan || 'free',
      subscriptionStatus: workspace.subscriptionStatus || 'active',
      cancelAtPeriodEnd: workspace.cancelAtPeriodEnd || false,
      currentPeriodEnd: workspace.currentPeriodEnd || null,
      stripeCustomerId: workspace.stripeCustomerId || null,
      razorpayCustomerId: workspace.razorpayCustomerId || null,
      billingDetails: workspace.billingDetails || {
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
      paymentMethods: this.getSanitizedPaymentMethods(workspace),
    };
  }

  /**
   * Update currency & billing details / address
   */
  async updateBillingSettings(
    workspaceId: string,
    dto: { currency?: string; billingDetails?: any },
  ): Promise<{
    currency: string;
    billingDetails: any;
    paymentMethods: any[];
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    if (dto.currency) {
      workspace.currency = normalizeCurrency(dto.currency);
    }

    if (dto.billingDetails) {
      workspace.billingDetails = {
        ...(workspace.billingDetails || {}),
        ...dto.billingDetails,
      };
      workspace.markModified?.('billingDetails');
    }

    await workspace.save();

    return {
      currency: workspace.currency,
      billingDetails: workspace.billingDetails,
      paymentMethods: this.getSanitizedPaymentMethods(workspace),
    };
  }

  /**
   * Add a payment method directly
   */
  async addPaymentMethod(
    workspaceId: string,
    methodDto: {
      type: 'card' | 'upi' | 'bank_transfer';
      gateway?: 'stripe' | 'razorpay' | 'local';
      brand?: string;
      last4?: string;
      expiryMonth?: string;
      expiryYear?: string;
      upiId?: string;
      holderName?: string;
      isDefault?: boolean;
    },
  ): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    this.upsertPaymentMethod(
      workspace,
      {
        id: `pm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        gateway: methodDto.gateway || 'local',
        type: methodDto.type || 'card',
        brand: methodDto.brand || 'Visa',
        last4: methodDto.last4 || '4242',
        expiryMonth: methodDto.expiryMonth || '12',
        expiryYear: methodDto.expiryYear || '28',
        upiId: methodDto.upiId || '',
        holderName: methodDto.holderName || '',
        tokenStatus: 'active',
      },
      methodDto.isDefault,
    );

    await workspace.save();

    return this.getSanitizedPaymentMethods(workspace);
  }

  /**
   * Delete a saved payment method (and detach / delete remote token best-effort)
   */
  async deletePaymentMethod(workspaceId: string, methodId: string): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const target = (workspace.paymentMethods || []).find((m) => m.id === methodId);
    const isMock = process.env.MOCK_SERVICES === 'true';

    if (target && !isMock) {
      if (target.stripePaymentMethodId && env.STRIPE_API_KEY) {
        try {
          const stripe = this.createStripeClient(env.STRIPE_API_KEY);
          await stripe.paymentMethods.detach(target.stripePaymentMethodId);
        } catch (err: any) {
          this.logger.warn(`[BillingService] Best-effort Stripe detach skipped: ${err.message}`);
        }
      }
      if (
        target.razorpayTokenId &&
        (target.razorpayCustomerId || workspace.razorpayCustomerId) &&
        env.RAZORPAY_KEY_ID &&
        env.RAZORPAY_KEY_SECRET
      ) {
        try {
          const razorpay = new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
          const custId = target.razorpayCustomerId || workspace.razorpayCustomerId;
          if (custId && typeof (razorpay.customers as any)?.deleteToken === 'function') {
            await (razorpay.customers as any).deleteToken(custId, target.razorpayTokenId);
          }
        } catch (err: any) {
          this.logger.warn(`[BillingService] Best-effort Razorpay token delete skipped: ${err.message}`);
        }
      }
    }

    const methods = (workspace.paymentMethods || []).filter((m) => m.id !== methodId);
    if (methods.length > 0 && !methods.some((m) => m.isDefault)) {
      methods[0].isDefault = true;
    }
    workspace.paymentMethods = methods;
    workspace.markModified?.('paymentMethods');
    await workspace.save();

    return this.getSanitizedPaymentMethods(workspace);
  }

  /**
   * Set default payment method
   */
  async setDefaultPaymentMethod(workspaceId: string, methodId: string): Promise<any[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const methods = workspace.paymentMethods || [];
    methods.forEach((m) => {
      m.isDefault = m.id === methodId;
    });
    workspace.paymentMethods = methods;
    workspace.markModified?.('paymentMethods');
    await workspace.save();

    return this.getSanitizedPaymentMethods(workspace);
  }

  /**
   * Complete payment using an existing saved payment method or a new one
   * Supports both Razorpay (INR + GST) and Stripe (USD)
   */
  async payWithMethod(
    workspaceId: string,
    dto: {
      gateway: 'razorpay' | 'stripe';
      plan?: string;
      paymentMethodId?: string;
      newMethod?: any;
    },
  ): Promise<{
    success: boolean;
    requiresAction?: boolean;
    gateway?: 'razorpay' | 'stripe';
    checkoutUrl?: string;
    sessionId?: string;
    orderId?: string;
    keyId?: string;
    gstAmount?: number;
    transactionId?: string;
    invoiceNumber?: string;
    plan?: string;
    amount?: number;
    currency?: string;
    paymentMethod?: any;
    prefill?: any;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const gateway = dto.gateway || 'razorpay';
    const plan = dto.plan || 'growth';

    this.assertPlanTransitionAllowed(workspace, plan);

    const paymentMethods = workspace.paymentMethods || [];
    let selectedMethod: any = null;

    if (dto.paymentMethodId) {
      selectedMethod = paymentMethods.find((m) => m.id === dto.paymentMethodId);
      if (!selectedMethod) {
        throw new BadRequestException('Selected payment method not found in workspace.');
      }
    } else if (dto.newMethod) {
      if (dto.newMethod.saveForFuture) {
        const updatedMethods = await this.addPaymentMethod(workspaceId, { ...dto.newMethod, gateway });
        selectedMethod = updatedMethods[updatedMethods.length - 1];
      } else {
        selectedMethod = {
          id: `pm_temp_${Date.now()}`,
          gateway,
          type: dto.newMethod.type || 'card',
          brand: dto.newMethod.brand || 'Visa',
          last4: dto.newMethod.last4 || '4242',
          upiId: dto.newMethod.upiId || '',
          holderName: dto.newMethod.holderName || '',
        };
      }
    } else if (paymentMethods.length > 0) {
      selectedMethod = paymentMethods.find((m) => m.isDefault) || paymentMethods[0];
    }

    const currency = normalizeCurrency(workspace.currency || 'USD');
    if (gateway === 'razorpay' && !isRazorpayCurrencySupported(currency)) {
      throw new BadRequestException(
        `Razorpay does not support currency '${currency}'. Please use Stripe for ${currency} checkout.`,
      );
    }

    const resolvedPrice = await this.resolvePlanPrice(plan, currency, 'monthly');
    const baseAmount = resolvedPrice.amount;
    const tax = this.calculateTaxBreakdown(baseAmount, currency, workspace);
    const gstAmount = tax.gstAmount;
    const totalAmount = tax.totalAmount;

    const isMock = process.env.MOCK_SERVICES === 'true';

    // 1. RAZORPAY PRODUCTION FLOW:
    if (gateway === 'razorpay') {
      if (!isMock) {
        const order = await this.createRazorpayOrder(workspaceId, baseAmount, plan);

        return {
          success: true,
          requiresAction: true,
          gateway: 'razorpay',
          orderId: order.orderId,
          amount: order.amount,
          currency: order.currency,
          keyId: order.keyId,
          gstAmount: order.gstAmount,
          plan,
          paymentMethod: this.sanitizePaymentMethod(selectedMethod),
          prefill: {
            name: selectedMethod?.holderName || workspace.billingDetails?.companyName || workspace.name,
            email: workspace.billingDetails?.billingEmail || undefined,
            contact: workspace.billingDetails?.phone || undefined,
            method: selectedMethod?.type === 'upi' ? 'upi' : selectedMethod?.type === 'card' ? 'card' : undefined,
            vpa: selectedMethod?.upiId || undefined,
          },
          message: 'Razorpay bank order generated. Please complete 2FA payment authorization in the popup.',
        };
      }
    }

    // 2. STRIPE PRODUCTION FLOW:
    if (gateway === 'stripe') {
      const apiKey = (env as any).STRIPE_SECRET_KEY || env.STRIPE_API_KEY;
      if (!isMock && apiKey) {
        if (workspace.stripeCustomerId && selectedMethod?.stripePaymentMethodId) {
          try {
            const stripe = this.createStripeClient(apiKey);
            const paymentIntent = await stripe.paymentIntents.create({
              amount: toMinorUnits(totalAmount, currency),
              currency: currency.toLowerCase(),
              customer: workspace.stripeCustomerId,
              payment_method: selectedMethod.stripePaymentMethodId,
              confirm: true,
              off_session: true,
              metadata: { workspaceId, plan, currency, gstRate: tax.gstRate },
            });

            if (paymentIntent.status === 'succeeded') {
              const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays } =
                await this.calculateSubscriptionPeriod(workspaceId, plan);

              workspace.plan = plan;
              workspace.active = true;
              workspace.subscriptionStatus = 'active';
              workspace.currentPeriodStart = periodStart;
              workspace.currentPeriodEnd = periodEnd;
              workspace.cancelAtPeriodEnd = false;
              await workspace.save();

              const { invoiceNumber } = await this.createDedicatedInvoice({
                workspaceId: workspace._id.toString(),
                workspace,
                plan,
                billingPeriodStart: periodStart,
                billingPeriodEnd: periodEnd,
                currency,
                baseAmount,
                taxableAmount: baseAmount,
                gstRate: tax.gstRate,
                cgstAmount: tax.cgstAmount,
                sgstAmount: tax.sgstAmount,
                igstAmount: tax.igstAmount,
                totalAmount,
                paymentGateway: 'stripe',
                paymentId: paymentIntent.id,
                status: 'paid',
                paymentMethodUsed: `${selectedMethod.brand || 'Card'} •••• ${selectedMethod.last4 || '4242'}`,
                notes: isUpgrade
                  ? `Stripe direct charge: ${plan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
                  : isExtension
                    ? `Stripe direct charge: ${plan.toUpperCase()} Renewal (+30 days extension)`
                    : `Charged via Stripe with tokenized card ${selectedMethod.last4}`,
              });

              return {
                success: true,
                requiresAction: false,
                gateway: 'stripe',
                transactionId: paymentIntent.id,
                invoiceNumber,
                plan,
                amount: totalAmount,
                currency,
                paymentMethod: this.sanitizePaymentMethod(selectedMethod),
                message: `Payment of ${formatCurrencyAmount(totalAmount, currency)} successfully charged to ${selectedMethod.brand} •••• ${selectedMethod.last4} via Stripe.`,
              };
            }
          } catch (stripeErr: any) {
            this.logger.warn(`[BillingService] Stripe off-session direct charge failed: ${stripeErr.message}. Creating checkout session.`);
          }
        }

        const session = await this.createStripeCheckoutSession(workspaceId, plan);
        return {
          success: true,
          requiresAction: true,
          gateway: 'stripe',
          checkoutUrl: session.checkoutUrl,
          sessionId: session.sessionId,
          plan,
          amount: totalAmount,
          currency,
          message: 'Redirecting to secure Stripe checkout...',
        };
      }
    }

    // 3. Fallback for Mock Testing
    const transactionId = `${gateway === 'razorpay' ? 'pay_rzp_' : 'ch_str_'}${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays } =
      await this.calculateSubscriptionPeriod(workspaceId, plan);

    workspace.plan = plan;
    workspace.active = true;
    workspace.subscriptionStatus = 'active';
    workspace.currentPeriodStart = periodStart;
    workspace.currentPeriodEnd = periodEnd;
    await workspace.save();

    const paymentMethodLabel = selectedMethod?.type === 'upi'
      ? `UPI (${selectedMethod.upiId})`
      : `${selectedMethod?.brand || 'Card'} •••• ${selectedMethod?.last4 || '4242'}`;

    const { invoiceNumber } = await this.createDedicatedInvoice({
      workspaceId: workspace._id.toString(),
      workspace,
      plan,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      currency,
      baseAmount,
      taxableAmount: baseAmount,
      gstRate: tax.gstRate,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalAmount,
      paymentGateway: gateway === 'stripe' ? 'stripe' : 'razorpay',
      paymentId: transactionId,
      status: 'paid',
      paymentMethodUsed: paymentMethodLabel,
      notes: isUpgrade
        ? `${plan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
        : isExtension
          ? `${plan.toUpperCase()} Renewal (+30 days extension)`
          : `Subscription charged via ${gateway.toUpperCase()} (Mock)`,
    });

    return {
      success: true,
      requiresAction: false,
      transactionId,
      invoiceNumber,
      plan,
      amount: totalAmount,
      currency,
      paymentMethod: this.sanitizePaymentMethod(selectedMethod),
      message: `Payment of ${formatCurrencyAmount(totalAmount, currency)} completed successfully (Mock Mode).`,
    };
  }

  /**
   * Cryptographically verify Razorpay client-side signature and activate subscription
   */
  async verifyRazorpayPayment(
    workspaceId: string,
    dto: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      plan?: string;
      savePaymentMethod?: boolean;
      paymentMethodId?: string;
    },
  ): Promise<{
    success: boolean;
    transactionId: string;
    invoiceNumber: string;
    plan: string;
    amount: number;
    currency: string;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const keySecret = env.RAZORPAY_KEY_SECRET;
    const keyId = env.RAZORPAY_KEY_ID;
    const isMock = process.env.MOCK_SERVICES === 'true' || !keySecret || !keyId;

    let paymentDetails: any = null;

    if (!isMock) {
      if (!dto.razorpay_order_id || !dto.razorpay_payment_id || !dto.razorpay_signature) {
        throw new BadRequestException('Missing Razorpay verification parameters');
      }

      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(`${dto.razorpay_order_id}|${dto.razorpay_payment_id}`)
        .digest('hex');

      const expectedBuf = Buffer.from(generatedSignature, 'utf8');
      const actualBuf = Buffer.from(dto.razorpay_signature, 'utf8');
      if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
        this.logger.error(`[BillingService] Signature mismatch for order ${dto.razorpay_order_id}`);
        throw new BadRequestException('Cryptographic payment verification failed. Invalid Razorpay signature.');
      }

      try {
        const razorpay = this.getRazorpayClient(keyId, keySecret);
        const payment = await razorpay.payments.fetch(dto.razorpay_payment_id);

        if (payment.status !== 'captured' && payment.status !== 'authorized') {
          throw new BadRequestException(
            `Payment ${dto.razorpay_payment_id} is in status '${payment.status}' on Razorpay and has not been completed.`,
          );
        }

        if (payment.order_id && payment.order_id !== dto.razorpay_order_id) {
          throw new BadRequestException('Razorpay payment does not correspond to the specified order.');
        }

        if (payment.notes?.purpose === 'tokenize_card') {
          throw new BadRequestException('Invalid payment purpose. Verification token orders cannot be used for plan activation.');
        }

        if (payment.notes?.workspaceId && payment.notes.workspaceId !== workspaceId) {
          throw new BadRequestException('Razorpay payment does not belong to this workspace.');
        }

        if (payment.status === 'authorized') {
          const captureCurrency = normalizeCurrency(payment.currency || workspace.currency || 'INR');
          await razorpay.payments.capture(dto.razorpay_payment_id, payment.amount, captureCurrency);
        }

        paymentDetails = payment;
      } catch (err: any) {
        if (err instanceof BadRequestException) throw err;
        this.logger.error(`[BillingService] Razorpay API verification failed: ${err.message}`);
        throw new BadRequestException(`Razorpay payment verification failed: ${err.message}`);
      }
    }

    const plan = dto.plan || 'growth';
    const currency = normalizeCurrency(paymentDetails?.currency || workspace.currency || 'INR');
    const resolvedPrice = await this.resolvePlanPrice(plan, currency, 'monthly');
    const baseAmount = resolvedPrice.amount;

    const couponCode = paymentDetails?.notes?.couponCode || '';
    const discountAmount = Number(paymentDetails?.notes?.discountAmount) || 0;
    const taxableBase = Math.max(0, Math.round((baseAmount - discountAmount) * 100) / 100);
    const tax = this.calculateTaxBreakdown(taxableBase, currency, workspace);
    const totalAmount = tax.totalAmount;
    const expectedMinorUnits = toMinorUnits(totalAmount, currency);

    if (!isMock && paymentDetails && paymentDetails.amount !== expectedMinorUnits) {
      throw new BadRequestException(
        `Payment amount mismatch. Expected ${formatCurrencyAmount(totalAmount, currency)} (${expectedMinorUnits} minor units) for ${plan} plan, but received ${paymentDetails.amount}.`,
      );
    }

    if (!isMock && couponCode) {
      await this.redeemCoupon(couponCode, dto.razorpay_payment_id);
    }

    const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays, message: periodMsg } =
      await this.calculateSubscriptionPeriod(workspaceId, plan);

    let paymentMethodLabel = 'Razorpay Verified Payment';
    if (paymentDetails) {
      const pmType = paymentDetails.method === 'upi' ? 'upi' : paymentDetails.method === 'card' ? 'card' : 'bank_transfer';
      const brand = paymentDetails.card?.network || paymentDetails.bank || 'Razorpay';
      const last4 = paymentDetails.card?.last4 || '';
      const expMonth = paymentDetails.card?.expiry_month ? String(paymentDetails.card.expiry_month).padStart(2, '0') : '';
      const expYear = paymentDetails.card?.expiry_year ? String(paymentDetails.card.expiry_year).slice(-2) : '';
      const holderName = paymentDetails.card?.name || workspace.name;

      paymentMethodLabel =
        pmType === 'upi'
          ? `UPI (${paymentDetails.vpa})`
          : pmType === 'card'
            ? `${brand} •••• ${last4}`
            : `Bank Transfer (${brand})`;

      if (dto.savePaymentMethod !== false && paymentDetails.token_id) {
        this.upsertPaymentMethod(workspace, {
          id: `pm_rzp_${paymentDetails.token_id}`,
          gateway: 'razorpay',
          type: pmType,
          brand,
          last4,
          expiryMonth: expMonth,
          expiryYear: expYear,
          upiId: paymentDetails.vpa || '',
          holderName,
          razorpayTokenId: paymentDetails.token_id,
          razorpayCustomerId: paymentDetails.customer_id || workspace.razorpayCustomerId || undefined,
          tokenStatus: 'active',
        });
      }
    }

    try {
      await this.saveWorkspaceWithRetry(workspaceId, (ws) => {
        ws.plan = plan;
        ws.active = true;
        ws.subscriptionStatus = 'active';
        ws.currentPeriodStart = periodStart;
        ws.currentPeriodEnd = periodEnd;
        ws.cancelAtPeriodEnd = false;
      });
    } catch (saveErr: any) {
      this.logger.warn(`[BillingService] Concurrency fallback in verifyRazorpayPayment: ${saveErr.message}`);
      await this.workspaceModel.updateOne(
        { _id: workspaceId },
        {
          $set: {
            plan,
            active: true,
            subscriptionStatus: 'active',
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
          },
        },
      );
    }

    const { invoiceNumber } = await this.createDedicatedInvoice({
      workspaceId: workspace._id.toString(),
      workspace,
      plan,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      currency,
      baseAmount,
      discountAmount,
      taxableAmount: taxableBase,
      gstRate: tax.gstRate,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalAmount,
      paymentGateway: 'razorpay',
      paymentId: dto.razorpay_payment_id,
      orderId: dto.razorpay_order_id,
      status: 'paid',
      couponCode: couponCode || null,
      paymentMethodUsed: paymentMethodLabel,
      notes: isUpgrade
        ? `Razorpay verified payment: ${plan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
        : isExtension
          ? `Razorpay verified payment: ${plan.toUpperCase()} Renewal (+30 days extension)`
          : `Razorpay verified payment captured for ${plan.toUpperCase()} plan`,
    });

    return {
      success: true,
      transactionId: dto.razorpay_payment_id,
      invoiceNumber,
      plan,
      amount: totalAmount,
      currency,
      message: periodMsg || `Razorpay payment verified & captured successfully. Workspace active on ${plan.toUpperCase()} plan.`,
    };
  }

  /**
   * Verify Stripe Checkout Session and activate subscription
   */
  async verifyStripeSession(
    workspaceId: string,
    sessionId: string,
  ): Promise<{
    success: boolean;
    sessionId: string;
    invoiceNumber: string;
    plan: string;
    amount: number;
    currency: string;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const apiKey = (env as any).STRIPE_SECRET_KEY || env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey || sessionId.startsWith('cs_mock_');

    let plan = 'growth';
    let currency = normalizeCurrency(workspace.currency || 'USD');
    let amount = 0;
    let baseAmount = 0;
    let customerId = '';
    let subscriptionId = '';
    let stripePaymentMethodLabel = 'Stripe Checkout';

    if (!isMock) {
      try {
        const stripe = this.createStripeClient(apiKey);
        const session = await stripe.checkout.sessions.retrieve(sessionId, {
          expand: ['payment_intent.payment_method'],
        });

        if (session.payment_status !== 'paid' && session.status !== 'complete') {
          throw new BadRequestException('Stripe checkout session has not been completed or paid');
        }

        if (session.metadata?.workspaceId && session.metadata.workspaceId !== workspaceId) {
          throw new BadRequestException('Checkout session does not belong to this workspace');
        }

        plan = session.metadata?.plan || 'growth';
        currency = normalizeCurrency(session.currency || session.metadata?.currency || workspace.currency || 'USD');
        if (session.amount_total !== undefined && session.amount_total !== null) {
          amount = fromMinorUnits(session.amount_total, currency);
        } else {
          const resolved = await this.resolvePlanPrice(plan, currency, 'monthly');
          amount = this.calculateTaxBreakdown(resolved.amount, currency, workspace).totalAmount;
        }
        const isDomesticIndia = isIndianTaxJurisdiction(workspace.billingDetails?.country, currency);
        baseAmount = isDomesticIndia ? Math.round((amount / 1.18) * 100) / 100 : amount;
        customerId = typeof session.customer === 'string' ? session.customer : (session.customer as any)?.id || '';
        subscriptionId = typeof session.subscription === 'string' ? session.subscription : (session.subscription as any)?.id || '';

        const pi = session.payment_intent as any;
        if (pi?.payment_method?.card) {
          const card = pi.payment_method.card;
          const brandName = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : 'Visa';
          stripePaymentMethodLabel = `${brandName} •••• ${card.last4 || '4242'}`;

          this.upsertPaymentMethod(workspace, {
            id: pi.payment_method.id,
            gateway: 'stripe',
            type: 'card',
            brand: brandName,
            last4: card.last4 || '4242',
            expiryMonth: String(card.exp_month || '12').padStart(2, '0'),
            expiryYear: String(card.exp_year || '28').slice(-2),
            holderName: pi.payment_method.billing_details?.name || workspace.name,
            stripePaymentMethodId: pi.payment_method.id,
            tokenStatus: 'active',
          });
        }
      } catch (err: any) {
        if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
        this.logger.error(`[BillingService] Stripe session verification error: ${err.message}`);
        throw new BadRequestException(`Stripe verification failed: ${err.message}`);
      }
    } else {
      const resolved = await this.resolvePlanPrice(plan, currency, 'monthly');
      baseAmount = resolved.amount;
      amount = this.calculateTaxBreakdown(baseAmount, currency, workspace).totalAmount;
    }

    const tax = this.calculateTaxBreakdown(baseAmount, currency, workspace);

    const { periodStart, periodEnd, isUpgrade, isExtension, bonusDays, message: periodMsg } =
      await this.calculateSubscriptionPeriod(workspaceId, plan);

    try {
      await this.saveWorkspaceWithRetry(workspaceId, (ws) => {
        ws.plan = plan;
        ws.active = true;
        ws.subscriptionStatus = 'active';
        ws.currentPeriodStart = periodStart;
        ws.currentPeriodEnd = periodEnd;
        ws.cancelAtPeriodEnd = false;
        if (customerId) ws.stripeCustomerId = customerId;
        if (subscriptionId) ws.stripeSubscriptionId = subscriptionId;
      });
    } catch (saveErr: any) {
      this.logger.warn(`[BillingService] Concurrency fallback in verifyStripeSession: ${saveErr.message}`);
      await this.workspaceModel.updateOne(
        { _id: workspaceId },
        {
          $set: {
            plan,
            active: true,
            subscriptionStatus: 'active',
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            cancelAtPeriodEnd: false,
            ...(customerId ? { stripeCustomerId: customerId } : {}),
            ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
          },
        },
      );
    }

    const { invoiceNumber } = await this.createDedicatedInvoice({
      workspaceId: workspace._id.toString(),
      workspace,
      plan,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      currency,
      baseAmount,
      taxableAmount: baseAmount,
      gstRate: tax.gstRate,
      cgstAmount: tax.cgstAmount,
      sgstAmount: tax.sgstAmount,
      igstAmount: tax.igstAmount,
      totalAmount: amount,
      paymentGateway: 'stripe',
      paymentId: sessionId,
      orderId: sessionId,
      status: 'paid',
      paymentMethodUsed: stripePaymentMethodLabel,
      notes: isUpgrade
        ? `Stripe verified session: ${plan.toUpperCase()} Upgrade (+${bonusDays} bonus days from remaining period)`
        : isExtension
          ? `Stripe verified session: ${plan.toUpperCase()} Renewal (+30 days extension)`
          : `Stripe verified checkout session for ${plan.toUpperCase()} plan`,
    });

    return {
      success: true,
      sessionId,
      invoiceNumber,
      plan,
      amount,
      currency,
      message: periodMsg || `Stripe subscription verified. Workspace active on ${plan.toUpperCase()} plan.`,
    };
  }

  /**
   * Cancel subscription (at period end)
   */
  async cancelSubscription(
    workspaceId: string,
    reason?: string,
  ): Promise<{
    success: boolean;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: Date | null;
    message: string;
  }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    const apiKey = env.STRIPE_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    if (!isMock && workspace.stripeSubscriptionId) {
      try {
        const stripe = this.createStripeClient(apiKey);
        await stripe.subscriptions.update(workspace.stripeSubscriptionId, {
          cancel_at_period_end: true,
        });
      } catch (err: any) {
        this.logger.warn(`[BillingService] Stripe subscription cancel error: ${err.message}`);
      }
    }

    if (!isMock && workspace.razorpaySubscriptionId) {
      try {
        const keyId = env.RAZORPAY_KEY_ID;
        const keySecret = env.RAZORPAY_KEY_SECRET;
        if (keyId && keySecret) {
          const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
          await (razorpay.subscriptions as any).cancel(workspace.razorpaySubscriptionId, true);
        }
      } catch (err: any) {
        this.logger.warn(`[BillingService] Razorpay subscription cancel error: ${err.message}`);
      }
    }

    workspace.cancelAtPeriodEnd = true;
    workspace.subscriptionStatus = 'canceling';
    await workspace.save();

    await this.auditLogModel.create({
      workspaceId: workspace._id.toString(),
      action: 'billing.subscription_canceled',
      resource: 'Workspace',
      resourceId: workspace._id.toString(),
      details: {
        plan: workspace.plan,
        reason: reason || 'User requested cancellation',
        canceledAt: new Date(),
        currentPeriodEnd: workspace.currentPeriodEnd,
      },
    });

    return {
      success: true,
      cancelAtPeriodEnd: true,
      currentPeriodEnd: workspace.currentPeriodEnd || null,
      message: 'Subscription scheduled for cancellation at the end of the billing cycle.',
    };
  }

  /**
   * Retrieve itemized invoice details for printing/downloading
   */
  async getInvoiceById(workspaceId: string, invoiceId: string): Promise<any> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    // 1. Try finding in dedicated Invoice model
    if (this.invoiceModel) {
      const isObjectId = /^[0-9a-fA-F]{24}$/.test(invoiceId);
      const invoiceQuery: any = { workspaceId };
      if (isObjectId) {
        invoiceQuery.$or = [
          { _id: invoiceId },
          { invoiceNumber: invoiceId },
          { paymentId: invoiceId },
        ];
      } else {
        invoiceQuery.$or = [
          { invoiceNumber: invoiceId },
          { paymentId: invoiceId },
        ];
      }

      const inv = await this.invoiceModel.findOne(invoiceQuery).lean().exec();
      if (inv) {
        const baseAmount = inv.baseAmount || Math.round(inv.totalAmount / 1.18);
        const gstAmount = inv.totalAmount - baseAmount;
        return {
          invoiceNumber: inv.invoiceNumber,
          date: (inv as any).createdAt,
          paidAt: inv.billingPeriodStart || (inv as any).createdAt,
          status: (inv.status || 'PAID').toUpperCase(),
          paymentGateway: inv.paymentGateway === 'stripe' ? 'Stripe' : 'Razorpay',
          paymentMethodUsed: (inv as any).details?.paymentMethodUsed || 'Direct Gateway',
          transactionId: inv.paymentId,
          plan: inv.plan,
          currency: inv.currency,
          baseAmount,
          discountAmount: inv.discountAmount || 0,
          taxableAmount: inv.taxableAmount || baseAmount,
          gstAmount,
          totalAmount: inv.totalAmount,
          gstRate: inv.gstRate || (inv.currency === 'INR' ? '18%' : '0%'),
          cgstAmount: inv.cgstAmount || 0,
          sgstAmount: inv.sgstAmount || 0,
          igstAmount: inv.igstAmount || 0,
          hsnSacCode: '998314',
          seller: inv.sellerDetails || {
            legalName: 'Aadi IT Services LLP',
            brandName: 'NotifyIQ',
            website: 'https://www.aadiitservices.com',
            description: 'NotifyIQ is a product of Aadi IT Services LLP. Trademark Registration is under process.',
            gstin: '07AAAAA0000A1Z5',
            hsnCode: '998314',
            address: 'Tower B, Cyber City, Sector 24, Gurugram, Haryana 122002, India',
            supportEmail: 'billing@aadiitservices.com',
          },
          buyer: {
            workspaceName: workspace.name,
            companyName: inv.buyerDetails?.companyName || workspace.billingDetails?.companyName || workspace.name,
            taxId: inv.buyerDetails?.taxId || workspace.billingDetails?.taxId || 'URP (Unregistered Person)',
            billingEmail: inv.buyerDetails?.billingEmail || workspace.billingDetails?.billingEmail || '',
            phone: inv.buyerDetails?.phone || workspace.billingDetails?.phone || '',
            address: inv.buyerDetails?.addressLine1 || `${workspace.billingDetails?.addressLine1 || ''} ${workspace.billingDetails?.addressLine2 || ''}`.trim() || 'Not Provided',
            city: inv.buyerDetails?.city || workspace.billingDetails?.city || '',
            state: inv.buyerDetails?.state || workspace.billingDetails?.state || '',
            postalCode: inv.buyerDetails?.postalCode || workspace.billingDetails?.postalCode || '',
            country: inv.buyerDetails?.country || workspace.billingDetails?.country || 'India',
          },
          lineItems: [
            {
              description: `NotifyIQ ${inv.plan.toUpperCase()} Subscription Plan (Monthly)`,
              hsnSac: '998314',
              quantity: 1,
              unitPrice: baseAmount,
              taxAmount: gstAmount,
              total: inv.totalAmount,
            },
          ],
        };
      }
    }

    // 2. Fallback to historical AuditLog records

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(invoiceId);
    const query: any = { workspaceId };
    if (isObjectId) {
      query.$or = [{ _id: invoiceId }, { 'details.invoiceNumber': invoiceId }, { 'details.transactionId': invoiceId }];
    } else {
      query.$or = [{ 'details.invoiceNumber': invoiceId }, { 'details.transactionId': invoiceId }];
    }

    const log = (await this.auditLogModel.findOne(query)) as any;
    if (!log) {
      throw new NotFoundException(`Invoice ${invoiceId} not found`);
    }

    if (log.action !== 'billing.payment_succeeded' && log.action !== 'billing.payment_refunded') {
      throw new NotFoundException(`Invoice ${invoiceId} is not a financial billing transaction.`);
    }

    const details = log.details || {};
    const invoiceNumber =
      details.invoiceNumber || `INV-${new Date(log.createdAt).getFullYear()}-${log._id.toString().substring(0, 6).toUpperCase()}`;
    const currency = details.currency || workspace.currency || 'INR';
    const totalAmount = details.totalAmount ?? details.amount;
    if (totalAmount == null) {
      throw new NotFoundException(`Invoice ${invoiceId} does not contain valid payment details.`);
    }
    const baseAmount = details.baseAmount || Math.round(totalAmount / 1.18);
    const gstAmount = details.gstAmount || totalAmount - baseAmount;

    return {
      invoiceNumber,
      date: log.createdAt,
      paidAt: details.paidAt || log.createdAt,
      status: details.status || 'PAID',
      paymentGateway: details.paymentGateway || 'Razorpay',
      paymentMethodUsed: details.paymentMethodUsed || 'Direct Gateway',
      transactionId: details.transactionId || details.eventId || log._id.toString(),
      plan: details.plan || workspace.plan || 'growth',
      currency,
      baseAmount,
      gstAmount,
      totalAmount,
      gstRate: currency === 'INR' ? '18%' : '0%',
      hsnSacCode: '998314',
      seller: {
        legalName: 'Aadi IT Services LLP',
        brandName: 'NotifyIQ',
        website: 'https://www.aadiitservices.com',
        description: 'NotifyIQ is a product of Aadi IT Services LLP. Trademark Registration is under process.',
        gstin: '07AAAAA0000A1Z5',
        hsnCode: '998314',
        address: 'Tower B, Cyber City, Sector 24, Gurugram, Haryana 122002, India',
        supportEmail: 'billing@aadiitservices.com',
      },
      buyer: {
        workspaceName: workspace.name,
        companyName: workspace.billingDetails?.companyName || workspace.name,
        taxId: workspace.billingDetails?.taxId || 'URP (Unregistered Person)',
        billingEmail: workspace.billingDetails?.billingEmail || '',
        phone: workspace.billingDetails?.phone || '',
        address: `${workspace.billingDetails?.addressLine1 || ''} ${workspace.billingDetails?.addressLine2 || ''}`.trim() || 'Not Provided',
        city: workspace.billingDetails?.city || '',
        state: workspace.billingDetails?.state || '',
        postalCode: workspace.billingDetails?.postalCode || '',
        country: workspace.billingDetails?.country || 'India',
      },
      lineItems: [
        {
          description: `NotifyIQ ${(details.plan || workspace.plan || 'growth').toUpperCase()} Subscription Plan (Monthly)`,
          hsnSac: '998314',
          quantity: 1,
          unitPrice: baseAmount,
          taxAmount: gstAmount,
          total: totalAmount,
        },
      ],
    };
  }
}
