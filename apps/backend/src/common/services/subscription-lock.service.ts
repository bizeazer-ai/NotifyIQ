import { Injectable, ForbiddenException, NotFoundException, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { SubscriptionPlan, SubscriptionPlanDocument, PlanFeatures } from '../../database/schemas/subscription-plan.schema.js';

export enum PlatformFeature {
  BROADCASTING = 'broadcasting',
  AUTO_REPLY = 'auto_reply',
  LEADS_TRACKER = 'leads_tracker',
  OUTBOUND_WEBHOOKS = 'outbound_webhooks',
  API_KEYS = 'api_keys',
  AI_FEATURES = 'ai_features',
}

const FEATURE_NAMES: Record<PlatformFeature, string> = {
  [PlatformFeature.BROADCASTING]: 'High-throughput broadcast campaigns',
  [PlatformFeature.AUTO_REPLY]: 'AI Auto-reply and visual flow automation',
  [PlatformFeature.LEADS_TRACKER]: 'AI Lead intelligence and pipeline tracker',
  [PlatformFeature.OUTBOUND_WEBHOOKS]: 'Outbound real-time webhooks',
  [PlatformFeature.API_KEYS]: 'Developer REST API keys',
  [PlatformFeature.AI_FEATURES]: 'Advanced AI features and vector knowledge base',
};

const FEATURE_FLAG_MAP: Record<PlatformFeature, keyof PlanFeatures> = {
  [PlatformFeature.BROADCASTING]: 'broadcasting',
  [PlatformFeature.AUTO_REPLY]: 'autoReply',
  [PlatformFeature.LEADS_TRACKER]: 'leadsTracker',
  [PlatformFeature.OUTBOUND_WEBHOOKS]: 'outboundWebhooks',
  [PlatformFeature.API_KEYS]: 'apiKeys',
  [PlatformFeature.AI_FEATURES]: 'aiFeatures',
};

@Injectable()
export class SubscriptionLockService {
  private readonly logger = new Logger(SubscriptionLockService.name);

  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @Optional() @InjectModel(SubscriptionPlan.name) private readonly planModel?: Model<SubscriptionPlanDocument>,
  ) {}

  /**
   * Asserts that a workspace has access to a specific premium platform feature.
   * Throws ForbiddenException with clear upgrade instructions if feature is not enabled for the workspace plan.
   */
  async assertFeatureAccess(workspaceId: string, feature: PlatformFeature): Promise<WorkspaceDocument> {
    const query = this.workspaceModel.findById(workspaceId);
    const workspace = await (query && typeof query.exec === 'function' ? query.exec() : query);
    if (!workspace) {
      throw new NotFoundException(`Workspace '${workspaceId}' not found.`);
    }

    const isInactive = workspace.active === false;
    if (isInactive) {
      throw new ForbiddenException('Workspace account is inactive. Please contact support.');
    }

    const planId = (workspace.plan || 'free').toLowerCase();
    let isAllowed = false;
    let planDisplayName = planId;

    if (this.planModel) {
      try {
        const planDoc = await this.planModel.findOne({ planId }).exec();
        if (planDoc) {
          planDisplayName = planDoc.name || planId;
          const targetKey = FEATURE_FLAG_MAP[feature];
          isAllowed = Boolean(planDoc.features?.[targetKey]);
        } else {
          isAllowed = planId !== 'free';
        }
      } catch (err: any) {
        this.logger.warn(`[SubscriptionLock] Failed to lookup plan '${planId}': ${err.message}`);
        isAllowed = planId !== 'free';
      }
    } else {
      isAllowed = planId !== 'free';
    }

    if (!isAllowed) {
      const featureLabel = FEATURE_NAMES[feature] || feature;
      this.logger.warn(`[SubscriptionLock] Denied '${feature}' access for workspace ${workspaceId} on plan '${planId}'`);
      throw new ForbiddenException(
        `${featureLabel} is not available on your current plan (${planDisplayName}). Please upgrade your subscription tier to unlock this feature.`
      );
    }

    return workspace;
  }

  /**
   * Non-throwing check for background workers, event listeners, or debouncers.
   * Returns true if workspace has access to the feature, false otherwise.
   */
  async hasFeatureAccess(workspaceId: string, feature: PlatformFeature): Promise<boolean> {
    try {
      await this.assertFeatureAccess(workspaceId, feature);
      return true;
    } catch {
      return false;
    }
  }
}
