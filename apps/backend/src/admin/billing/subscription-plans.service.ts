import { Injectable, OnModuleInit, NotFoundException, ConflictException, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { SubscriptionPlan, SubscriptionPlanDocument } from '../../database/schemas/subscription-plan.schema.js';
import { CreateSubscriptionPlanDto } from './dto/create-subscription-plan.dto.js';
import { UpdateSubscriptionPlanDto } from './dto/update-subscription-plan.dto.js';

export const DEFAULT_SUBSCRIPTION_PLANS: CreateSubscriptionPlanDto[] = [
  {
    planId: 'free',
    name: 'Free Starter',
    description: 'Starter plan for small businesses with basic manual inbox replies',
    priceMonthlyInr: 0,
    priceMonthlyUsd: 0,
    priceYearlyInr: 0,
    priceYearlyUsd: 0,
    aiMonthlyTokenLimit: 0,
    aiMonthlySpendCapUsd: 0,
    features: {
      broadcasting: false,
      autoReply: false,
      leadsTracker: false,
      outboundWebhooks: false,
      apiKeys: false,
      aiFeatures: false,
      customBranding: false,
    },
    maxContacts: 100,
    maxCampaignsMonthly: 0,
    isActive: true,
    isPublic: true,
  },
  {
    planId: 'growth',
    name: 'Growth',
    description: 'Ideal for growing businesses requiring AI auto-replies, lead capture, and broadcasts',
    priceMonthlyInr: 3999,
    priceMonthlyUsd: 49,
    priceYearlyInr: 38390,
    priceYearlyUsd: 470,
    aiMonthlyTokenLimit: 500_000,
    aiMonthlySpendCapUsd: 25,
    features: {
      broadcasting: true,
      autoReply: true,
      leadsTracker: true,
      outboundWebhooks: true,
      apiKeys: true,
      aiFeatures: true,
      customBranding: false,
    },
    maxContacts: 10_000,
    maxCampaignsMonthly: 50,
    isActive: true,
    isPublic: true,
  },
  {
    planId: 'enterprise',
    name: 'Enterprise',
    description: 'Complete WhatsApp powerhouse with maximum AI capacity, custom webhooks, and white-labeling',
    priceMonthlyInr: 14999,
    priceMonthlyUsd: 199,
    priceYearlyInr: 143990,
    priceYearlyUsd: 1910,
    aiMonthlyTokenLimit: 5_000_000,
    aiMonthlySpendCapUsd: 150,
    features: {
      broadcasting: true,
      autoReply: true,
      leadsTracker: true,
      outboundWebhooks: true,
      apiKeys: true,
      aiFeatures: true,
      customBranding: true,
    },
    maxContacts: 100_000,
    maxCampaignsMonthly: 500,
    isActive: true,
    isPublic: true,
  },
];

@Injectable()
export class SubscriptionPlansService implements OnModuleInit {
  private readonly logger = new Logger(SubscriptionPlansService.name);

  constructor(
    @InjectModel(SubscriptionPlan.name)
    private readonly planModel: Model<SubscriptionPlanDocument>,
  ) {}

  async onModuleInit() {
    await this.seedDefaultPlansIfEmpty();
  }

  /**
   * Seeds standard Free, Growth, and Enterprise plans if collection is empty or missing them.
   */
  async seedDefaultPlansIfEmpty(): Promise<void> {
    for (const planDef of DEFAULT_SUBSCRIPTION_PLANS) {
      const existing = await this.planModel.findOne({ planId: planDef.planId });
      if (!existing) {
        this.logger.log(`[SubscriptionPlans] Seeding default plan: ${planDef.planId} (${planDef.name})`);
        await this.planModel.create(planDef);
      }
    }
  }

  /**
   * Lists all plans, optionally filtering by active or public flags.
   */
  async listPlans(filters?: { isActive?: boolean; isPublic?: boolean }): Promise<SubscriptionPlanDocument[]> {
    const query: any = {};
    if (filters?.isActive !== undefined) query.isActive = filters.isActive;
    if (filters?.isPublic !== undefined) query.isPublic = filters.isPublic;

    return this.planModel.find(query).sort({ priceMonthlyInr: 1 }).exec();
  }

  /**
   * Retrieves single plan by unique planId.
   */
  async getPlan(planId: string): Promise<SubscriptionPlanDocument> {
    const plan = await this.planModel.findOne({ planId: planId.toLowerCase() }).exec();
    if (!plan) {
      throw new NotFoundException(`Subscription plan '${planId}' not found.`);
    }
    return plan;
  }

  /**
   * Creates a new subscription tier.
   */
  async createPlan(dto: CreateSubscriptionPlanDto): Promise<SubscriptionPlanDocument> {
    const normalizedId = dto.planId.toLowerCase().trim();
    const existing = await this.planModel.findOne({ planId: normalizedId });
    if (existing) {
      throw new ConflictException(`Subscription plan with ID '${normalizedId}' already exists.`);
    }

    const created = await this.planModel.create({
      ...dto,
      planId: normalizedId,
    });

    this.logger.log(`[SubscriptionPlans] Created new plan '${created.planId}' (${created.name})`);
    return created;
  }

  /**
   * Updates an existing subscription tier.
   */
  async updatePlan(planId: string, dto: UpdateSubscriptionPlanDto): Promise<SubscriptionPlanDocument> {
    const plan = await this.getPlan(planId);

    if (dto.name !== undefined) plan.name = dto.name;
    if (dto.description !== undefined) plan.description = dto.description;
    if (dto.priceMonthlyInr !== undefined) plan.priceMonthlyInr = dto.priceMonthlyInr;
    if (dto.priceMonthlyUsd !== undefined) plan.priceMonthlyUsd = dto.priceMonthlyUsd;
    if (dto.priceYearlyInr !== undefined) plan.priceYearlyInr = dto.priceYearlyInr;
    if (dto.priceYearlyUsd !== undefined) plan.priceYearlyUsd = dto.priceYearlyUsd;
    if (dto.aiMonthlyTokenLimit !== undefined) plan.aiMonthlyTokenLimit = dto.aiMonthlyTokenLimit;
    if (dto.aiMonthlySpendCapUsd !== undefined) plan.aiMonthlySpendCapUsd = dto.aiMonthlySpendCapUsd;
    if (dto.maxContacts !== undefined) plan.maxContacts = dto.maxContacts;
    if (dto.maxCampaignsMonthly !== undefined) plan.maxCampaignsMonthly = dto.maxCampaignsMonthly;
    if (dto.isActive !== undefined) plan.isActive = dto.isActive;
    if (dto.isPublic !== undefined) plan.isPublic = dto.isPublic;

    if (dto.features) {
      plan.features = {
        ...plan.features,
        ...dto.features,
      };
      plan.markModified('features');
    }

    await plan.save();
    this.logger.log(`[SubscriptionPlans] Updated plan '${planId}'`);
    return plan;
  }

  /**
   * Toggles the active status of a plan.
   */
  async togglePlan(planId: string): Promise<SubscriptionPlanDocument> {
    const plan = await this.getPlan(planId);
    plan.isActive = !plan.isActive;
    await plan.save();
    this.logger.log(`[SubscriptionPlans] Toggled plan '${planId}' active status to: ${plan.isActive}`);
    return plan;
  }

  /**
   * Returns active public plans for client checkout and pricing UI.
   */
  async getPublicPlans(): Promise<SubscriptionPlanDocument[]> {
    return this.planModel
      .find({ isActive: true, isPublic: true })
      .sort({ priceMonthlyInr: 1 })
      .exec();
  }
}
