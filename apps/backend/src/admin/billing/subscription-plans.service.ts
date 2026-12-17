import {
  Injectable,
  OnModuleInit,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  SubscriptionPlan,
  SubscriptionPlanDocument,
  CurrencyPriceEntry,
  PlanFeatures,
} from '../../database/schemas/subscription-plan.schema.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { CreateSubscriptionPlanDto } from './dto/create-subscription-plan.dto.js';
import { UpdateSubscriptionPlanDto } from './dto/update-subscription-plan.dto.js';
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  LEGACY_FEATURE_KEY_MAP,
  ENTITLEMENT_TO_LEGACY_FEATURE_MAP,
  resolveDefaultStorageLimitBytes,
} from './constants/subscription-plans.constant.js';

export { DEFAULT_SUBSCRIPTION_PLANS };

const ISO_4217_REGEX = /^[A-Z]{3}$/;

@Injectable()
export class SubscriptionPlansService implements OnModuleInit {
  private readonly logger = new Logger(SubscriptionPlansService.name);

  constructor(
    @InjectModel(SubscriptionPlan.name)
    private readonly planModel: Model<SubscriptionPlanDocument>,
    @Optional()
    @InjectModel(Workspace.name)
    private readonly workspaceModel?: Model<WorkspaceDocument>,
  ) {}

  async onModuleInit() {
    await this.seedDefaultPlansIfEmpty();
  }

  /**
   * Normalizes and validates dynamic currencyPricing map and keeps legacy INR/USD fields in sync.
   */
  private normalizeCurrencyPricing(
    inputPricing?: Record<string, CurrencyPriceEntry>,
    legacy?: {
      priceMonthlyInr?: number;
      priceMonthlyUsd?: number;
      priceYearlyInr?: number;
      priceYearlyUsd?: number;
    },
    existingPricing?: Record<string, CurrencyPriceEntry>,
  ): {
    currencyPricing: Record<string, CurrencyPriceEntry>;
    priceMonthlyInr: number;
    priceMonthlyUsd: number;
    priceYearlyInr: number;
    priceYearlyUsd: number;
  } {
    const normalized: Record<string, CurrencyPriceEntry> = {};

    if (inputPricing !== undefined) {
      for (const [rawCode, entry] of Object.entries(inputPricing)) {
        const code = rawCode.trim().toUpperCase();
        if (!ISO_4217_REGEX.test(code)) {
          throw new BadRequestException(
            `Invalid ISO-4217 currency code '${rawCode}'. Expected 3 uppercase letters (e.g. INR, USD, EUR, GBP).`,
          );
        }
        const monthly = Number(entry?.monthly);
        const yearly = Number(entry?.yearly);
        if (!Number.isFinite(monthly) || monthly < 0 || !Number.isFinite(yearly) || yearly < 0) {
          throw new BadRequestException(
            `Invalid pricing for currency '${code}': monthly and yearly prices must be non-negative numbers.`,
          );
        }
        normalized[code] = { monthly, yearly };
      }
    } else if (existingPricing) {
      for (const [rawCode, entry] of Object.entries(existingPricing)) {
        const code = rawCode.trim().toUpperCase();
        if (entry && Number.isFinite(Number(entry.monthly)) && Number.isFinite(Number(entry.yearly))) {
          normalized[code] = { monthly: Number(entry.monthly), yearly: Number(entry.yearly) };
        }
      }
    }

    // Apply legacy INR/USD overrides when explicitly supplied (and not overridden by explicit currencyPricing)
    const hasExplicitInr = inputPricing !== undefined && Object.keys(normalized).includes('INR');
    const hasExplicitUsd = inputPricing !== undefined && Object.keys(normalized).includes('USD');

    if (!hasExplicitInr && (legacy?.priceMonthlyInr !== undefined || legacy?.priceYearlyInr !== undefined)) {
      normalized.INR = {
        monthly: legacy.priceMonthlyInr ?? normalized.INR?.monthly ?? 0,
        yearly: legacy.priceYearlyInr ?? normalized.INR?.yearly ?? 0,
      };
    }

    if (!hasExplicitUsd && (legacy?.priceMonthlyUsd !== undefined || legacy?.priceYearlyUsd !== undefined)) {
      normalized.USD = {
        monthly: legacy.priceMonthlyUsd ?? normalized.USD?.monthly ?? 0,
        yearly: legacy.priceYearlyUsd ?? normalized.USD?.yearly ?? 0,
      };
    }

    return {
      currencyPricing: normalized,
      priceMonthlyInr: normalized.INR?.monthly ?? legacy?.priceMonthlyInr ?? 0,
      priceMonthlyUsd: normalized.USD?.monthly ?? legacy?.priceMonthlyUsd ?? 0,
      priceYearlyInr: normalized.INR?.yearly ?? legacy?.priceYearlyInr ?? 0,
      priceYearlyUsd: normalized.USD?.yearly ?? legacy?.priceYearlyUsd ?? 0,
    };
  }

  /**
   * Normalizes dynamic entitlements map and keeps legacy camelCase features object in sync.
   */
  private normalizeEntitlementsAndFeatures(
    inputEntitlements?: Record<string, boolean>,
    inputFeatures?: Partial<PlanFeatures>,
    existingEntitlements?: Record<string, boolean>,
    existingFeatures?: Partial<PlanFeatures>,
  ): {
    entitlements: Record<string, boolean>;
    features: PlanFeatures;
  } {
    const entitlements: Record<string, boolean> = {
      ...(existingEntitlements || {}),
    };

    const features: PlanFeatures = {
      broadcasting: Boolean(existingFeatures?.broadcasting),
      autoReply: Boolean(existingFeatures?.autoReply),
      leadsTracker: Boolean(existingFeatures?.leadsTracker),
      outboundWebhooks: Boolean(existingFeatures?.outboundWebhooks),
      apiKeys: Boolean(existingFeatures?.apiKeys),
      aiFeatures: Boolean(existingFeatures?.aiFeatures),
      customBranding: Boolean(existingFeatures?.customBranding),
    };

    // Sync any legacy features that existed prior to entitlements migration
    for (const [camelKey, snakeKey] of Object.entries(LEGACY_FEATURE_KEY_MAP)) {
      if (entitlements[snakeKey] === undefined && (existingFeatures as any)?.[camelKey] !== undefined) {
        entitlements[snakeKey] = Boolean((existingFeatures as any)[camelKey]);
      }
    }

    // Apply legacy features updates
    if (inputFeatures) {
      for (const [camelKey, val] of Object.entries(inputFeatures)) {
        if (val !== undefined) {
          (features as any)[camelKey] = Boolean(val);
          const snakeKey = LEGACY_FEATURE_KEY_MAP[camelKey];
          if (snakeKey) {
            entitlements[snakeKey] = Boolean(val);
          }
        }
      }
    }

    // Apply dynamic entitlements updates (takes precedence when both supplied)
    if (inputEntitlements) {
      for (const [rawKey, val] of Object.entries(inputEntitlements)) {
        const key = rawKey.trim().toLowerCase();
        if (!key) continue;
        entitlements[key] = Boolean(val);
        const legacyCamel = ENTITLEMENT_TO_LEGACY_FEATURE_MAP[key];
        if (legacyCamel) {
          (features as any)[legacyCamel] = Boolean(val);
        }
      }
    }

    return { entitlements, features };
  }

  /**
   * Seeds standard Free, Growth, and Enterprise plans if collection is empty or missing them,
   * and backfills currencyPricing / entitlements on legacy plan documents.
   */
  async seedDefaultPlansIfEmpty(): Promise<void> {
    for (const planDef of DEFAULT_SUBSCRIPTION_PLANS) {
      const existing = await this.planModel.findOne({ planId: planDef.planId });
      if (!existing) {
        this.logger.log(`[SubscriptionPlans] Seeding default plan: ${planDef.planId} (${planDef.name})`);
        await this.planModel.create(planDef);
      } else if (typeof existing.save === 'function') {
        let modified = false;

        const hasCurrencyPricing =
          existing.currencyPricing && Object.keys(existing.currencyPricing).length > 0;
        if (!hasCurrencyPricing) {
          const synced = this.normalizeCurrencyPricing(planDef.currencyPricing, {
            priceMonthlyInr: existing.priceMonthlyInr ?? planDef.priceMonthlyInr,
            priceMonthlyUsd: existing.priceMonthlyUsd ?? planDef.priceMonthlyUsd,
            priceYearlyInr: existing.priceYearlyInr ?? planDef.priceYearlyInr,
            priceYearlyUsd: existing.priceYearlyUsd ?? planDef.priceYearlyUsd,
          });
          existing.currencyPricing = synced.currencyPricing;
          existing.markModified?.('currencyPricing');
          modified = true;
        }

        const hasEntitlements = existing.entitlements && Object.keys(existing.entitlements).length > 0;
        if (!hasEntitlements) {
          const synced = this.normalizeEntitlementsAndFeatures(
            planDef.entitlements,
            existing.features,
          );
          existing.entitlements = synced.entitlements;
          existing.markModified?.('entitlements');
          modified = true;
        }

        if (existing.storageLimitBytes === undefined || existing.storageLimitBytes === null) {
          existing.storageLimitBytes =
            planDef.storageLimitBytes ?? resolveDefaultStorageLimitBytes(planDef.planId);
          modified = true;
        }

        if (modified) {
          await existing.save();
          this.logger.log(`[SubscriptionPlans] Backfilled currencyPricing & entitlements on plan: ${planDef.planId}`);
        }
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

    const pricing = this.normalizeCurrencyPricing(dto.currencyPricing, {
      priceMonthlyInr: dto.priceMonthlyInr,
      priceMonthlyUsd: dto.priceMonthlyUsd,
      priceYearlyInr: dto.priceYearlyInr,
      priceYearlyUsd: dto.priceYearlyUsd,
    });

    const { entitlements, features } = this.normalizeEntitlementsAndFeatures(
      dto.entitlements,
      dto.features,
    );

    const created = await this.planModel.create({
      ...dto,
      planId: normalizedId,
      currencyPricing: pricing.currencyPricing,
      priceMonthlyInr: pricing.priceMonthlyInr,
      priceMonthlyUsd: pricing.priceMonthlyUsd,
      priceYearlyInr: pricing.priceYearlyInr,
      priceYearlyUsd: pricing.priceYearlyUsd,
      storageLimitBytes: dto.storageLimitBytes ?? resolveDefaultStorageLimitBytes(normalizedId),
      features,
      entitlements,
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
    if (dto.aiMonthlyTokenLimit !== undefined) plan.aiMonthlyTokenLimit = dto.aiMonthlyTokenLimit;
    if (dto.aiMonthlySpendCapUsd !== undefined) plan.aiMonthlySpendCapUsd = dto.aiMonthlySpendCapUsd;
    if (dto.maxContacts !== undefined) plan.maxContacts = dto.maxContacts;
    if (dto.maxCampaignsMonthly !== undefined) plan.maxCampaignsMonthly = dto.maxCampaignsMonthly;
    if (dto.storageLimitBytes !== undefined) plan.storageLimitBytes = dto.storageLimitBytes;
    if (dto.isActive !== undefined) plan.isActive = dto.isActive;
    if (dto.isPublic !== undefined) plan.isPublic = dto.isPublic;

    const hasPricingUpdate =
      dto.currencyPricing !== undefined ||
      dto.priceMonthlyInr !== undefined ||
      dto.priceMonthlyUsd !== undefined ||
      dto.priceYearlyInr !== undefined ||
      dto.priceYearlyUsd !== undefined;

    if (hasPricingUpdate) {
      const synced = this.normalizeCurrencyPricing(
        dto.currencyPricing,
        {
          priceMonthlyInr: dto.priceMonthlyInr,
          priceMonthlyUsd: dto.priceMonthlyUsd,
          priceYearlyInr: dto.priceYearlyInr,
          priceYearlyUsd: dto.priceYearlyUsd,
        },
        plan.currencyPricing,
      );
      plan.currencyPricing = synced.currencyPricing;
      plan.priceMonthlyInr = synced.priceMonthlyInr;
      plan.priceMonthlyUsd = synced.priceMonthlyUsd;
      plan.priceYearlyInr = synced.priceYearlyInr;
      plan.priceYearlyUsd = synced.priceYearlyUsd;
      plan.markModified('currencyPricing');
    }

    if (dto.features || dto.entitlements) {
      const synced = this.normalizeEntitlementsAndFeatures(
        dto.entitlements,
        dto.features,
        plan.entitlements,
        plan.features,
      );
      plan.features = synced.features;
      plan.entitlements = synced.entitlements;
      plan.markModified('features');
      plan.markModified('entitlements');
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

  /**
   * Sets or clears a SuperAdmin per-workspace storage quota override (in bytes).
   */
  async setWorkspaceStorageOverride(
    workspaceId: string,
    storageLimitOverrideBytes: number | null,
  ): Promise<{
    workspaceId: string;
    storageLimitOverrideBytes: number | null;
    storageUsedBytes: number;
  }> {
    if (!this.workspaceModel) {
      throw new BadRequestException('Workspace model is unavailable.');
    }
    if (
      storageLimitOverrideBytes !== null &&
      (!Number.isFinite(storageLimitOverrideBytes) || storageLimitOverrideBytes < 0)
    ) {
      throw new BadRequestException('storageLimitOverrideBytes must be a non-negative number or null.');
    }

    const updated = await this.workspaceModel
      .findByIdAndUpdate(
        workspaceId,
        { $set: { storageLimitOverrideBytes } },
        { new: true },
      )
      .exec();

    if (!updated) {
      throw new NotFoundException(`Workspace '${workspaceId}' not found.`);
    }

    this.logger.log(
      `[SubscriptionPlans] Set storage override for workspace '${workspaceId}' to ${
        storageLimitOverrideBytes === null ? 'plan default (null)' : `${storageLimitOverrideBytes} bytes`
      }`,
    );

    return {
      workspaceId: updated._id.toString(),
      storageLimitOverrideBytes: updated.storageLimitOverrideBytes ?? null,
      storageUsedBytes: updated.storageUsedBytes ?? 0,
    };
  }
}
