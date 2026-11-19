import {
  Injectable,
  ForbiddenException,
  NotFoundException,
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

export { PlatformFeature };

@Injectable()
export class SubscriptionLockService {
  private readonly logger = new Logger(SubscriptionLockService.name);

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
   * Returns true if workspace has access to the feature, false otherwise (fails closed).
   */
  async hasFeatureAccess(workspaceId: string, feature: string): Promise<boolean> {
    try {
      await this.assertFeatureAccess(workspaceId, feature);
      return true;
    } catch {
      return false;
    }
  }
}
