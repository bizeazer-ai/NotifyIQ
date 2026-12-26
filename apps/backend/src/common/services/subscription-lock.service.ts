import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import {
  SubscriptionPlan,
  SubscriptionPlanDocument,
} from '../../database/schemas/subscription-plan.schema.js';
import {
  PlatformFeatureDefinition,
  PlatformFeatureDefinitionDocument,
} from '../../database/schemas/platform-feature.schema.js';
import {
  PlatformFeature,
  featureKeyToLegacyCamel,
} from '../constants/platform-features.constant.js';
import { resolveDefaultStorageLimitBytes } from '../../admin/billing/constants/subscription-plans.constant.js';

export { PlatformFeature };

export interface WorkspaceStorageSummary {
  usedBytes: number;
  reservedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  percentage: number;
  plan: string;
  planName: string;
  isOverridden: boolean;
}

export interface StorageQuotaReservation {
  reservedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  plan: string;
  planName: string;
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

@Injectable()
export class SubscriptionLockService {
  private readonly logger = new Logger(SubscriptionLockService.name);
  private readonly featureAccessCache = new Map<string, { allowed: boolean; expiresAt: number }>();
  private static readonly CACHE_TTL_MS = 30_000;

  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @Optional()
    @InjectModel(SubscriptionPlan.name)
    private readonly planModel?: Model<SubscriptionPlanDocument>,
    @Optional()
    @InjectModel(PlatformFeatureDefinition.name)
    private readonly featureModel?: Model<PlatformFeatureDefinitionDocument>,
  ) {}

  /**
   * Resolves whether a dynamic feature key is enabled on a SubscriptionPlan document.
   * Checks dynamic `planDoc.entitlements` first, then falls back only for legacy
   * documents to camelCase fields on `planDoc.features`. Defaults strictly to false.
   */
  private resolvePlanEntitlement(planDoc: SubscriptionPlanDocument, featureKey: string): boolean {
    const entitlements = planDoc.entitlements as
      | Record<string, boolean>
      | Map<string, boolean>
      | undefined;

    if (entitlements instanceof Map) {
      if (entitlements.has(featureKey)) {
        return Boolean(entitlements.get(featureKey));
      }
    } else if (
      entitlements &&
      typeof entitlements === 'object' &&
      Object.prototype.hasOwnProperty.call(entitlements, featureKey)
    ) {
      return Boolean(entitlements[featureKey]);
    }

    // Legacy compatibility fallback for pre-migration plan documents
    const legacyFeatures = planDoc.features as unknown as Record<string, unknown> | undefined;
    if (legacyFeatures && typeof legacyFeatures === 'object') {
      const camelKey = featureKeyToLegacyCamel(featureKey);
      if (camelKey in legacyFeatures) {
        return Boolean(legacyFeatures[camelKey]);
      }
    }

    return false;
  }

  /**
   * Looks up dynamic feature metadata (display name and global active status)
   * from the PlatformFeature catalog collection.
   */
  private async lookupFeatureDefinition(
    featureKey: string,
  ): Promise<PlatformFeatureDefinitionDocument | null> {
    if (!this.featureModel) return null;
    try {
      const query = this.featureModel.findOne({ key: featureKey });
      return await (query && typeof (query as any).exec === 'function'
        ? (query as any).exec()
        : query);
    } catch (err: any) {
      this.logger.error(
        `[SubscriptionLock] Failed to query feature catalog for '${featureKey}': ${err.message}`,
      );
      throw new ServiceUnavailableException(
        'Unable to verify platform feature catalog. Please try again shortly.',
      );
    }
  }

  /**
   * Asserts that a workspace has access to any platform feature key (built-in or dynamic).
   * Strictly fails closed on missing plans, disabled features, or database lookup errors.
   */
  async assertFeatureAccess(workspaceId: string, feature: string): Promise<WorkspaceDocument> {
    const featureKey = (feature || '').trim().toLowerCase();
    if (!featureKey) {
      throw new ForbiddenException('A valid platform feature key is required.');
    }

    const query = this.workspaceModel.findById(workspaceId);
    const workspace = await (query && typeof (query as any).exec === 'function'
      ? (query as any).exec()
      : query);

    if (!workspace) {
      throw new NotFoundException(`Workspace '${workspaceId}' not found.`);
    }

    if (workspace.active === false) {
      throw new ForbiddenException('Workspace account is inactive. Please contact support.');
    }

    if (!this.planModel) {
      this.logger.error(
        `[SubscriptionLock] SubscriptionPlan model unavailable; failing closed for '${featureKey}'.`,
      );
      throw new ServiceUnavailableException(
        'Subscription entitlement verification is temporarily unavailable.',
      );
    }

    const planId = (workspace.plan || 'free').toLowerCase();
    let planDoc: SubscriptionPlanDocument | null = null;
    try {
      const planQuery = this.planModel.findOne({ planId });
      planDoc = await (planQuery && typeof (planQuery as any).exec === 'function'
        ? (planQuery as any).exec()
        : planQuery);
    } catch (err: any) {
      this.logger.error(
        `[SubscriptionLock] DB lookup failed for plan '${planId}' (failing closed): ${err.message}`,
      );
      throw new ServiceUnavailableException(
        'Unable to verify subscription plan entitlements. Please try again shortly.',
      );
    }

    if (!planDoc) {
      this.logger.warn(
        `[SubscriptionLock] Plan '${planId}' not found for workspace ${workspaceId}; failing closed.`,
      );
      throw new ForbiddenException(
        `Your workspace subscription plan (${planId}) could not be verified. Please contact support or update your plan.`,
      );
    }

    const planDisplayName = planDoc.name || planId;
    if (planDoc.isActive === false) {
      throw new ForbiddenException(
        `Your current subscription plan (${planDisplayName}) is no longer active. Please switch to an active plan.`,
      );
    }

    const featureDef = await this.lookupFeatureDefinition(featureKey);
    const featureLabel = featureDef?.name || featureKey.replace(/_/g, ' ');

    if (featureDef && featureDef.isActive === false) {
      this.logger.warn(
        `[SubscriptionLock] Denied globally disabled feature '${featureKey}' for workspace ${workspaceId}.`,
      );
      throw new ForbiddenException(
        `${featureLabel} is currently disabled on this platform.`,
      );
    }

    const isAllowed = this.resolvePlanEntitlement(planDoc, featureKey);

    if (!isAllowed) {
      this.logger.warn(
        `[SubscriptionLock] Denied '${featureKey}' access for workspace ${workspaceId} on plan '${planId}'`,
      );
      throw new ForbiddenException(
        `${featureLabel} is not available on your current plan (${planDisplayName}). Please upgrade your subscription tier to unlock this feature.`,
      );
    }

    return workspace;
  }

  /**
   * Non-throwing check for background workers, event listeners, or debouncers.
   * Cached for 30s per workspace+feature to avoid repeated DB round-trips under burst traffic.
   */
  async hasFeatureAccess(workspaceId: string, feature: string): Promise<boolean> {
    const cacheKey = `${workspaceId}:${(feature || '').trim().toLowerCase()}`;
    const cached = this.featureAccessCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.allowed;
    }

    try {
      await this.assertFeatureAccess(workspaceId, feature);
      if (this.featureAccessCache.size > 2000) {
        const oldest = this.featureAccessCache.keys().next().value;
        if (oldest) this.featureAccessCache.delete(oldest);
      }
      this.featureAccessCache.set(cacheKey, {
        allowed: true,
        expiresAt: Date.now() + SubscriptionLockService.CACHE_TTL_MS,
      });
      return true;
    } catch {
      this.featureAccessCache.set(cacheKey, {
        allowed: false,
        expiresAt: Date.now() + 10_000, // shorter TTL on denial
      });
      return false;
    }
  }

  invalidateWorkspaceCache(workspaceId: string): void {
    const prefix = `${workspaceId}:`;
    for (const key of this.featureAccessCache.keys()) {
      if (key.startsWith(prefix)) {
        this.featureAccessCache.delete(key);
      }
    }
  }

  private async execQuery<T>(query: any): Promise<T> {
    return await (query && typeof query.exec === 'function' ? query.exec() : query);
  }

  /**
   * Loads workspace and its active SubscriptionPlan, failing closed on missing or DB errors.
   */
  private async loadWorkspaceAndPlan(workspaceId: string): Promise<{
    workspace: WorkspaceDocument;
    planDoc: SubscriptionPlanDocument;
    planId: string;
    planName: string;
    planDefaultLimitBytes: number;
    limitBytes: number;
    isOverridden: boolean;
  }> {
    const workspace = await this.execQuery<WorkspaceDocument | null>(
      this.workspaceModel.findById(workspaceId),
    );
    if (!workspace) {
      throw new NotFoundException(`Workspace '${workspaceId}' not found.`);
    }
    if (workspace.active === false) {
      throw new ForbiddenException('Workspace account is inactive. Please contact support.');
    }

    if (!this.planModel) {
      this.logger.error(
        `[SubscriptionLock] SubscriptionPlan model unavailable; failing closed for storage quota.`,
      );
      throw new ServiceUnavailableException(
        'Subscription entitlement verification is temporarily unavailable.',
      );
    }

    const planId = (workspace.plan || 'free').toLowerCase();
    let planDoc: SubscriptionPlanDocument | null = null;
    try {
      planDoc = await this.execQuery<SubscriptionPlanDocument | null>(
        this.planModel.findOne({ planId }),
      );
    } catch (err: any) {
      this.logger.error(
        `[SubscriptionLock] DB lookup failed for plan '${planId}' (failing closed): ${err.message}`,
      );
      throw new ServiceUnavailableException(
        'Unable to verify subscription plan entitlements. Please try again shortly.',
      );
    }

    if (!planDoc) {
      throw new ForbiddenException(
        `Your workspace subscription plan (${planId}) could not be verified. Please contact support or update your plan.`,
      );
    }

    const planName = planDoc.name || planId;
    if (planDoc.isActive === false) {
      throw new ForbiddenException(
        `Your current subscription plan (${planName}) is no longer active. Please switch to an active plan.`,
      );
    }

    const planDefaultLimitBytes =
      typeof planDoc.storageLimitBytes === 'number' && Number.isFinite(planDoc.storageLimitBytes)
        ? planDoc.storageLimitBytes
        : resolveDefaultStorageLimitBytes(planId);

    const override = workspace.storageLimitOverrideBytes;
    const isOverridden =
      override !== null && override !== undefined && typeof override === 'number' && Number.isFinite(override);
    const limitBytes = isOverridden ? Math.max(0, Number(override)) : planDefaultLimitBytes;

    return {
      workspace,
      planDoc,
      planId,
      planName,
      planDefaultLimitBytes,
      limitBytes,
      isOverridden,
    };
  }

  /**
   * Returns current workspace storage usage, quota limit, percentage, and plan tier.
   */
  async getStorageSummary(workspaceId: string): Promise<WorkspaceStorageSummary> {
    const { workspace, planId, planName, limitBytes, isOverridden } =
      await this.loadWorkspaceAndPlan(workspaceId);

    const usedBytes = Math.max(0, Number(workspace.storageUsedBytes ?? 0));
    const reservedBytes = Math.max(0, Number(workspace.storageReservedBytes ?? 0));
    const effectiveUsed = usedBytes + reservedBytes;
    const remainingBytes = Math.max(0, limitBytes - effectiveUsed);
    const percentage =
      limitBytes > 0
        ? Math.min(100, Math.round((effectiveUsed / limitBytes) * 10000) / 100)
        : 100;

    return {
      usedBytes,
      reservedBytes,
      limitBytes,
      remainingBytes,
      percentage,
      plan: planId,
      planName,
      isOverridden,
    };
  }

  /**
   * Atomically verifies quota and reserves `requestedBytes` on `storageReservedBytes`
   * before uploading to R2, preventing concurrent over-quota race conditions.
   * Throws structured 413 PayloadTooLargeException (or 403 ForbiddenException when limit is 0)
   * when storage quota is exceeded.
   */
  async reserveStorageQuota(
    workspaceId: string,
    requestedBytes: number,
  ): Promise<StorageQuotaReservation> {
    if (!Number.isFinite(requestedBytes) || requestedBytes < 0) {
      throw new BadRequestException('Requested storage size must be a non-negative number of bytes.');
    }

    const { planId, planName, planDefaultLimitBytes, limitBytes } =
      await this.loadWorkspaceAndPlan(workspaceId);

    const updated = await this.execQuery<WorkspaceDocument | null>(
      this.workspaceModel.findOneAndUpdate(
        {
          _id: workspaceId,
          active: { $ne: false },
          $expr: {
            $lte: [
              {
                $add: [
                  { $ifNull: ['$storageUsedBytes', 0] },
                  { $ifNull: ['$storageReservedBytes', 0] },
                  requestedBytes,
                ],
              },
              { $ifNull: ['$storageLimitOverrideBytes', planDefaultLimitBytes] },
            ],
          },
        },
        {
          $inc: { storageReservedBytes: requestedBytes },
        },
        { new: true },
      ),
    );

    if (!updated) {
      const fresh = await this.execQuery<WorkspaceDocument | null>(
        this.workspaceModel.findById(workspaceId),
      );
      if (!fresh) {
        throw new NotFoundException(`Workspace '${workspaceId}' not found.`);
      }
      if (fresh.active === false) {
        throw new ForbiddenException('Workspace account is inactive. Please contact support.');
      }

      const usedBytes = Math.max(0, Number(fresh.storageUsedBytes ?? 0));
      const reservedBytes = Math.max(0, Number(fresh.storageReservedBytes ?? 0));
      const effectiveLimit =
        fresh.storageLimitOverrideBytes !== null &&
        fresh.storageLimitOverrideBytes !== undefined &&
        Number.isFinite(fresh.storageLimitOverrideBytes)
          ? Math.max(0, Number(fresh.storageLimitOverrideBytes))
          : limitBytes;
      const remainingBytes = Math.max(0, effectiveLimit - (usedBytes + reservedBytes));

      const errorPayload = {
        error: 'STORAGE_QUOTA_EXCEEDED',
        code: 'STORAGE_QUOTA_EXCEEDED',
        message:
          effectiveLimit <= 0
            ? `Object storage is not enabled on your ${planName} plan. Please upgrade your subscription.`
            : `Storage quota exceeded (${formatBytesHuman(usedBytes + reservedBytes)} used of ${formatBytesHuman(effectiveLimit)} on ${planName} plan; requested ${formatBytesHuman(requestedBytes)}, remaining ${formatBytesHuman(remainingBytes)}).`,
        details: {
          usedBytes,
          reservedBytes,
          requestedBytes,
          limitBytes: effectiveLimit,
          remainingBytes,
          plan: planId,
          planName,
          upgradeRequired: true,
        },
      };

      this.logger.warn(
        `[SubscriptionLock] Storage quota exceeded for workspace ${workspaceId} (${planId}): used=${usedBytes}, reserved=${reservedBytes}, requested=${requestedBytes}, limit=${effectiveLimit}`,
      );

      if (effectiveLimit <= 0) {
        throw new ForbiddenException({ statusCode: 403, ...errorPayload });
      }
      throw new PayloadTooLargeException({ statusCode: 413, ...errorPayload });
    }

    const usedAfter = Math.max(0, Number(updated.storageUsedBytes ?? 0));
    const reservedAfter = Math.max(0, Number(updated.storageReservedBytes ?? 0));
    const effectiveLimitAfter =
      updated.storageLimitOverrideBytes !== null &&
      updated.storageLimitOverrideBytes !== undefined &&
      Number.isFinite(updated.storageLimitOverrideBytes)
        ? Math.max(0, Number(updated.storageLimitOverrideBytes))
        : limitBytes;

    return {
      reservedBytes: requestedBytes,
      limitBytes: effectiveLimitAfter,
      remainingBytes: Math.max(0, effectiveLimitAfter - (usedAfter + reservedAfter)),
      plan: planId,
      planName,
    };
  }

  /**
   * Commits previously reserved bytes into `storageUsedBytes` after upload succeeds.
   */
  async commitStorageReservation(workspaceId: string, bytes: number): Promise<void> {
    if (!Number.isFinite(bytes) || bytes <= 0) return;

    const updated = await this.execQuery<WorkspaceDocument | null>(
      this.workspaceModel.findOneAndUpdate(
        { _id: workspaceId, storageReservedBytes: { $gte: bytes } },
        { $inc: { storageReservedBytes: -bytes, storageUsedBytes: bytes } },
        { new: true },
      ),
    );

    if (!updated) {
      await this.execQuery(
        this.workspaceModel.findByIdAndUpdate(
          workspaceId,
          { $set: { storageReservedBytes: 0 }, $inc: { storageUsedBytes: bytes } },
          { new: true },
        ),
      );
    }
  }

  /**
   * Releases previously reserved bytes without committing (e.g., on upload failure).
   */
  async releaseStorageReservation(workspaceId: string, bytes: number): Promise<void> {
    if (!Number.isFinite(bytes) || bytes <= 0) return;

    const updated = await this.execQuery<WorkspaceDocument | null>(
      this.workspaceModel.findOneAndUpdate(
        { _id: workspaceId, storageReservedBytes: { $gte: bytes } },
        { $inc: { storageReservedBytes: -bytes } },
        { new: true },
      ),
    );

    if (!updated) {
      await this.execQuery(
        this.workspaceModel.findByIdAndUpdate(
          workspaceId,
          { $set: { storageReservedBytes: 0 } },
          { new: true },
        ),
      );
    }
  }

  /**
   * Atomically decrements committed `storageUsedBytes` on file deletion (never below 0).
   */
  async decrementStorageUsage(workspaceId: string, bytes: number): Promise<void> {
    if (!Number.isFinite(bytes) || bytes <= 0) return;

    const updated = await this.execQuery<WorkspaceDocument | null>(
      this.workspaceModel.findOneAndUpdate(
        { _id: workspaceId, storageUsedBytes: { $gte: bytes } },
        { $inc: { storageUsedBytes: -bytes } },
        { new: true },
      ),
    );

    if (!updated) {
      await this.execQuery(
        this.workspaceModel.findByIdAndUpdate(
          workspaceId,
          { $set: { storageUsedBytes: 0 } },
          { new: true },
        ),
      );
    }
  }
}
