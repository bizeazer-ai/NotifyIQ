import { Injectable, NotFoundException, BadRequestException, ConflictException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type Stripe from 'stripe';
import Razorpay from 'razorpay';
import { env } from '@notifyiq/config';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { AuditLog, AuditLogDocument } from '../../database/schemas/audit-log.schema.js';
import { Coupon, CouponDocument } from '../../database/schemas/coupon.schema.js';
import { Invoice, InvoiceDocument } from '../../database/schemas/invoice.schema.js';
import { SubscriptionPlan, SubscriptionPlanDocument } from '../../database/schemas/subscription-plan.schema.js';
import { StripeClientService } from '../../common/services/stripe-client.service.js';
import { normalizeCurrency, toMinorUnits } from '../../common/utils/currency.util.js';
import { CreateCouponDto } from './dto/create-coupon.dto.js';
import { ProcessRefundDto } from './dto/process-refund.dto.js';

import { escapeRegExp } from '../../common/utils/regex.util.js';

@Injectable()
export class AdminBillingService {
  constructor(
    @InjectModel(Workspace.name) private workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(AuditLog.name) private auditLogModel: Model<AuditLogDocument>,
    @InjectModel(Coupon.name) private couponModel: Model<CouponDocument>,
    @Optional() private readonly stripeClientService?: StripeClientService,
    @Optional() @InjectModel(Invoice.name) private invoiceModel?: Model<InvoiceDocument>,
    @Optional() @InjectModel(SubscriptionPlan.name) private planModel?: Model<SubscriptionPlanDocument>,
  ) {}

  private async buildPlanPriceLookup(): Promise<Map<string, SubscriptionPlanDocument>> {
    const map = new Map<string, SubscriptionPlanDocument>();
    if (!this.planModel) return map;
    const plans = await this.planModel.find({}).lean().exec();
    for (const p of plans as any[]) {
      if (p?.planId) {
        map.set(String(p.planId).toLowerCase(), p);
      }
    }
    return map;
  }

  private resolveMonthlyPriceFromPlan(plan: any, currency: string): number {
    if (!plan) return 0;
    const code = currency.trim().toUpperCase();
    const configured = plan.currencyPricing?.[code]?.monthly;
    if (configured !== undefined && Number.isFinite(Number(configured))) {
      return Number(configured);
    }
    if (code === 'INR' && plan.priceMonthlyInr !== undefined) return Number(plan.priceMonthlyInr);
    if (code === 'USD' && plan.priceMonthlyUsd !== undefined) return Number(plan.priceMonthlyUsd);
    return 0;
  }

  async getBillingOverview() {
    const [totalWorkspaces, payingWorkspaces, paidWorkspaces, planMap] = await Promise.all([
      this.workspaceModel.countDocuments(),
      this.workspaceModel.countDocuments({ plan: { $ne: 'free' } }),
      this.workspaceModel.find({ plan: { $ne: 'free' } }),
      this.buildPlanPriceLookup(),
    ]);

    let mrrInr = 0;
    let mrrUsd = 0;
    for (const w of paidWorkspaces) {
      const currency = (w.currency || 'USD').toUpperCase();
      const plan = planMap.get((w.plan || '').toLowerCase());
      const price = this.resolveMonthlyPriceFromPlan(plan, currency);
      if (currency === 'INR') {
        mrrInr += price;
      } else {
        mrrUsd += price;
      }
    }

    // Fetch recent 10 billing log entries
    const recentTransactions = await this.auditLogModel
      .find({ action: { $regex: /^billing\./ } })
      .sort({ createdAt: -1 })
      .limit(10)
      .exec();

    return {
      metrics: {
        totalWorkspaces,
        payingWorkspaces,
        freeWorkspaces: totalWorkspaces - payingWorkspaces,
        mrr: {
          inr: mrrInr,
          usd: mrrUsd,
          reconciledUsdTotal: Math.round(mrrUsd + mrrInr / 85),
        },
      },
      recentTransactions: recentTransactions.map((t) => ({
        id: t._id,
        workspaceId: t.workspaceId,
        action: t.action,
        details: t.details,
        createdAt: (t as any).createdAt,
      })),
    };
  }

  async getInvoices(gateway?: string, status?: string, page = 1, limit = 20) {
    const filter: Record<string, any> = { action: { $regex: /^billing\./ } };

    if (gateway) {
      filter['details.paymentGateway'] = new RegExp(`^${escapeRegExp(gateway)}$`, 'i');
    }

    if (status === 'success') {
      filter.action = 'billing.payment_succeeded';
    } else if (status === 'failed') {
      filter.action = 'billing.payment_failed';
    }

    const skip = (page - 1) * limit;
    const [total, logs] = await Promise.all([
      this.auditLogModel.countDocuments(filter),
      this.auditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
    ]);

    return {
      data: logs.map((log) => ({
        id: log._id,
        workspaceId: log.workspaceId,
        action: log.action,
        gateway: log.details?.paymentGateway || 'Unknown',
        amount: log.details?.amount || 0,
        currency: log.details?.currency || 'INR',
        plan: log.details?.plan || 'N/A',
        notes: log.details?.notes || '',
        createdAt: (log as any).createdAt,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async processRefund(dto: ProcessRefundDto, adminUser: any) {
    const workspace = await this.workspaceModel.findById(dto.workspaceId);
    if (!workspace) {
      throw new NotFoundException(`Workspace ${dto.workspaceId} not found`);
    }

    // Resolve original invoice (if present) for authoritative currency & full-refund threshold
    const originalInvoice = this.invoiceModel
      ? await this.invoiceModel.findOne({
          workspaceId: (workspace._id as any).toString(),
          paymentId: dto.transactionId,
        })
      : null;

    const refundCurrency = normalizeCurrency(originalInvoice?.currency || workspace.currency || 'USD');
    const refundAmountMinorUnits = toMinorUnits(dto.amount, refundCurrency);

    let refundResult: any;
    const isMock = process.env.MOCK_SERVICES === 'true';

    if (dto.paymentGateway === 'Stripe') {
      if (isMock || !this.stripeClientService?.isConfigured()) {
        refundResult = { refundId: `re_mock_${Date.now()}`, status: 'succeeded' };
      } else {
        const stripe = this.stripeClientService.getClient();
        const refundParams: Stripe.RefundCreateParams = {
          amount: refundAmountMinorUnits,
          reason: 'requested_by_customer',
        };
        if (dto.transactionId.startsWith('pi_')) {
          refundParams.payment_intent = dto.transactionId;
        } else {
          refundParams.charge = dto.transactionId;
        }
        refundResult = await stripe.refunds.create(refundParams);
      }
    } else {
      // Razorpay
      const keyId = env.RAZORPAY_KEY_ID;
      const keySecret = env.RAZORPAY_KEY_SECRET;
      if (isMock || !keyId || !keySecret) {
        refundResult = { refundId: `rfnd_mock_${Date.now()}`, status: 'processed' };
      } else {
        const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
        refundResult = await razorpay.payments.refund(dto.transactionId, {
          amount: refundAmountMinorUnits,
          notes: { reason: dto.reasonCode, adminEmail: adminUser.email },
        });
      }
    }

    // Record in tenant audit trail
    await this.auditLogModel.create({
      workspaceId: (workspace._id as any).toString(),
      action: 'billing.refund_issued',
      resource: 'Billing',
      resourceId: dto.transactionId,
      details: {
        paymentGateway: dto.paymentGateway,
        amount: dto.amount,
        currency: refundCurrency,
        reasonCode: dto.reasonCode,
        adminEmail: adminUser.email,
        refundResult,
      },
    });

    // Dynamically determine full-refund threshold from original Invoice or DB plan price
    let fullRefundThreshold: number | null = originalInvoice?.totalAmount ?? null;
    if (fullRefundThreshold === null && this.planModel && workspace.plan && workspace.plan !== 'free') {
      const activePlan = await this.planModel.findOne({ planId: workspace.plan.toLowerCase() }).lean().exec();
      const planPrice = this.resolveMonthlyPriceFromPlan(activePlan, refundCurrency);
      if (planPrice > 0) {
        fullRefundThreshold = planPrice;
      }
    }

    if (fullRefundThreshold !== null && dto.amount >= fullRefundThreshold) {
      workspace.plan = 'free';
      workspace.subscriptionStatus = 'canceled';
      await workspace.save();

      if (originalInvoice) {
        originalInvoice.status = 'refunded';
        await originalInvoice.save();
      }
    }

    return {
      success: true,
      message: `Refund of ${dto.amount} ${refundCurrency} successfully processed via ${dto.paymentGateway}`,
      refundResult,
    };
  }

  async getRevenueAnalytics() {
    const [workspaces, planMap] = await Promise.all([
      this.workspaceModel.find({}, { plan: 1, currency: 1, active: 1 }),
      this.buildPlanPriceLookup(),
    ]);

    const planCounts: Record<string, number> = { free: 0, growth: 0, enterprise: 0 };
    const currencyCounts: Record<string, number> = { INR: 0, USD: 0, EUR: 0, GBP: 0 };

    let estimatedMrrInr = 0;
    let estimatedMrrUsd = 0;
    let totalPaid = 0;

    workspaces.forEach((w) => {
      const planKey = (w.plan || 'free').toLowerCase();
      const currency = (w.currency || 'USD').toUpperCase();
      planCounts[planKey] = (planCounts[planKey] || 0) + 1;
      currencyCounts[currency] = (currencyCounts[currency] || 0) + 1;

      if (planKey !== 'free') {
        totalPaid += 1;
        const planDoc = planMap.get(planKey);
        const monthlyPrice = this.resolveMonthlyPriceFromPlan(planDoc, currency);
        if (currency === 'INR') {
          estimatedMrrInr += monthlyPrice;
        } else {
          estimatedMrrUsd += monthlyPrice;
        }
      }
    });

    const totalCount = workspaces.length || 1;
    const paidConversionRate = Number(((totalPaid / totalCount) * 100).toFixed(2));
    const arrUsd = (estimatedMrrUsd + estimatedMrrInr / 85) * 12;

    const arpuUsd = totalPaid > 0 ? Math.round((estimatedMrrUsd + estimatedMrrInr / 85) / totalPaid) : 0;

    return {
      overview: {
        totalWorkspaces: totalCount,
        paidWorkspaces: totalPaid,
        paidConversionRate,
        arpuUsd,
        arrUsd: Math.round(arrUsd),
      },
      mrrBreakdown: {
        inr: estimatedMrrInr,
        usd: estimatedMrrUsd,
      },
      planDistribution: planCounts,
      currencyDistribution: currencyCounts,
    };
  }

  async createCoupon(dto: CreateCouponDto) {
    const existing = await this.couponModel.findOne({ code: dto.code.toUpperCase() });
    if (existing) {
      throw new ConflictException(`Coupon code '${dto.code}' already exists.`);
    }

    const coupon = await this.couponModel.create({
      code: dto.code.toUpperCase(),
      discountType: dto.discountType,
      discountAmount: dto.discountAmount,
      currency: dto.currency || 'INR',
      maxRedemptions: dto.maxRedemptions || 100,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      isActive: true,
    });

    return coupon;
  }

  async listCoupons() {
    return this.couponModel.find().sort({ createdAt: -1 }).exec();
  }

  async toggleCoupon(id: string) {
    const coupon = await this.couponModel.findById(id);
    if (!coupon) {
      throw new NotFoundException(`Coupon ${id} not found`);
    }

    coupon.isActive = !coupon.isActive;
    await coupon.save();
    return coupon;
  }
}
