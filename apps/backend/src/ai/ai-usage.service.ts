import { Injectable, Logger, ForbiddenException, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AiUsageEvent, AiUsageEventDocument } from '../database/schemas/ai-usage-event.schema.js';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { SubscriptionPlan, SubscriptionPlanDocument } from '../database/schemas/subscription-plan.schema.js';

export interface RecordAiUsageDto {
  workspaceId: string;
  feature: 'sentiment' | 'reply' | 'transcription' | 'chatbot' | 'embedding' | 'rag' | 'suggestions' | 'lead_extraction';
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCost?: number;
  flaggedForReview?: boolean;
  flagReason?: string | null;
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(
    @InjectModel(AiUsageEvent.name) private readonly aiUsageModel: Model<AiUsageEventDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @Optional() @InjectModel(SubscriptionPlan.name) private readonly planModel?: Model<SubscriptionPlanDocument>,
  ) {}

  /**
   * Returns the monthly token allowance for a given workspace plan.
   * Dynamically checks SubscriptionPlan collection, falling back to standard limits.
   */
  async getMonthlyLimit(plan?: string): Promise<number> {
    const normalizedPlan = (plan || 'free').toLowerCase();
    if (this.planModel) {
      try {
        const planDoc = await this.planModel.findOne({ planId: normalizedPlan }).exec();
        if (planDoc) {
          return planDoc.aiMonthlyTokenLimit ?? 0;
        }
      } catch (err: any) {
        this.logger.warn(`[AiUsageService] Could not lookup plan ${normalizedPlan}: ${err.message}`);
      }
    }
    const fallback: Record<string, number> = { free: 0, growth: 500_000, enterprise: 5_000_000 };
    return fallback[normalizedPlan] ?? 0;
  }

  /**
   * Calculates total tokens consumed by a workspace in the current calendar month.
   */
  async getMonthlyUsage(workspaceId: string): Promise<{ totalTokens: number; totalCost: number; eventCount: number }> {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    let wsObjectId: any = workspaceId;
    try {
      if (typeof workspaceId === 'string' && Types.ObjectId.isValid(workspaceId)) {
        wsObjectId = new Types.ObjectId(workspaceId);
      }
    } catch {
      wsObjectId = workspaceId;
    }

    const result = await this.aiUsageModel.aggregate([
      {
        $match: {
          $or: [
            { workspaceId: wsObjectId },
            { workspaceId: String(workspaceId) },
          ],
          createdAt: { $gte: startOfMonth },
        },
      },
      {
        $group: {
          _id: null,
          totalPromptTokens: { $sum: '$promptTokens' },
          totalCompletionTokens: { $sum: '$completionTokens' },
          totalCost: { $sum: '$estimatedCost' },
          eventCount: { $sum: 1 },
        },
      },
    ]);

    if (!result || result.length === 0) {
      return { totalTokens: 0, totalCost: 0, eventCount: 0 };
    }

    const item = result[0];
    return {
      totalTokens: item.totalTokens ?? ((item.totalPromptTokens || 0) + (item.totalCompletionTokens || 0)),
      totalCost: item.totalCost || 0,
      eventCount: item.eventCount || 0,
    };
  }

  /**
   * Retrieves comprehensive AI usage analytics for the current calendar month:
   * - High-level summary (total, prompt, completion, cost, plan quota, spend cap)
   * - Feature-by-feature breakdown (tokens, cost, count, percentage)
   * - Model-by-model breakdown
   * - Live audit ledger of the 50 most recent consumption events
   */
  async getDetailedUsage(workspaceId: string): Promise<{
    summary: {
      totalTokens: number;
      promptTokens: number;
      completionTokens: number;
      estimatedCost: number;
      eventCount: number;
      monthlyLimit: number;
      remainingTokens: number;
      percentUsed: number;
      plan: string;
      spendCap: number;
    };
    breakdownByFeature: Array<{
      feature: string;
      label: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCost: number;
      count: number;
      percentage: number;
    }>;
    breakdownByModel: Array<{
      model: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCost: number;
      count: number;
    }>;
    recentEvents: Array<any>;
  }> {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    let wsObjectId: any = workspaceId;
    try {
      if (typeof workspaceId === 'string' && Types.ObjectId.isValid(workspaceId)) {
        wsObjectId = new Types.ObjectId(workspaceId);
      }
    } catch {
      wsObjectId = workspaceId;
    }

    const matchFilter = {
      $or: [
        { workspaceId: wsObjectId },
        { workspaceId: String(workspaceId) },
      ],
      createdAt: { $gte: startOfMonth },
    };

    const [featureAgg, modelAgg, recentEvents, workspace] = await Promise.all([
      this.aiUsageModel.aggregate([
        { $match: matchFilter },
        {
          $group: {
            _id: '$feature',
            promptTokens: { $sum: '$promptTokens' },
            completionTokens: { $sum: '$completionTokens' },
            totalTokens: { $sum: { $add: ['$promptTokens', '$completionTokens'] } },
            estimatedCost: { $sum: '$estimatedCost' },
            count: { $sum: 1 },
          },
        },
        { $sort: { totalTokens: -1 } },
      ]),
      this.aiUsageModel.aggregate([
        { $match: matchFilter },
        {
          $group: {
            _id: '$model',
            promptTokens: { $sum: '$promptTokens' },
            completionTokens: { $sum: '$completionTokens' },
            totalTokens: { $sum: { $add: ['$promptTokens', '$completionTokens'] } },
            estimatedCost: { $sum: '$estimatedCost' },
            count: { $sum: 1 },
          },
        },
        { $sort: { totalTokens: -1 } },
      ]),
      this.aiUsageModel
        .find(matchFilter)
        .sort({ createdAt: -1 })
        .limit(50)
        .lean()
        .exec(),
      this.workspaceModel.findById(workspaceId).exec(),
    ]);

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;
    let totalCost = 0;
    let eventCount = 0;

    for (const f of featureAgg) {
      totalPromptTokens += f.promptTokens || 0;
      totalCompletionTokens += f.completionTokens || 0;
      totalTokens += f.totalTokens || 0;
      totalCost += f.estimatedCost || 0;
      eventCount += f.count || 0;
    }

    const plan = (workspace?.plan || 'free').toLowerCase();
    let planDoc: SubscriptionPlanDocument | null = null;
    if (this.planModel) {
      try {
        planDoc = await this.planModel.findOne({ planId: plan }).exec();
      } catch (err: any) {
        this.logger.warn(`[AiUsageService] Plan lookup error for ${plan}: ${err.message}`);
      }
    }
    const monthlyLimit = planDoc ? (planDoc.aiMonthlyTokenLimit ?? 0) : await this.getMonthlyLimit(plan);
    const spendCap = (workspace as any)?.aiSettings?.monthlyCapUsd ?? planDoc?.aiMonthlySpendCapUsd ?? 0;

    const FEATURE_LABELS: Record<string, string> = {
      suggestions: 'Suggested Replies',
      sentiment: 'Sentiment Analysis',
      rag: 'Knowledge Base (RAG)',
      lead_extraction: 'Lead Intelligence',
      transcription: 'Voice Transcription',
      reply: 'Auto-Reply Generator',
      chatbot: 'Conversational Assistant',
      embedding: 'Vector Embeddings',
    };

    const breakdownByFeature = featureAgg.map((item) => {
      const itemTokens = item.totalTokens || 0;
      return {
        feature: item._id,
        label: FEATURE_LABELS[item._id] || item._id,
        promptTokens: item.promptTokens || 0,
        completionTokens: item.completionTokens || 0,
        totalTokens: itemTokens,
        estimatedCost: Number((item.estimatedCost || 0).toFixed(6)),
        count: item.count || 0,
        percentage: totalTokens > 0 ? Number(((itemTokens / totalTokens) * 100).toFixed(1)) : 0,
      };
    });

    const breakdownByModel = modelAgg.map((item) => ({
      model: item._id || 'unknown',
      promptTokens: item.promptTokens || 0,
      completionTokens: item.completionTokens || 0,
      totalTokens: item.totalTokens || 0,
      estimatedCost: Number((item.estimatedCost || 0).toFixed(6)),
      count: item.count || 0,
    }));

    const summary = {
      totalTokens,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      estimatedCost: Number(totalCost.toFixed(6)),
      eventCount,
      monthlyLimit,
      remainingTokens: Math.max(0, monthlyLimit - totalTokens),
      percentUsed: monthlyLimit > 0 ? Math.min(100, Number(((totalTokens / monthlyLimit) * 100).toFixed(1))) : 0,
      plan,
      spendCap,
    };

    return {
      summary,
      breakdownByFeature,
      breakdownByModel,
      recentEvents,
    };
  }

  /**
   * Checks if workspace has sufficient tokens remaining for this month.
   * Throws ForbiddenException if monthly limit or spend ceiling is reached or if workspace is on free plan.
   */
  async checkAndConsumeTokens(workspaceId: string, estimatedTokens = 100): Promise<{ allowed: boolean; remainingTokens: number; limit: number; currentUsage: number; projectedUsage: number }> {
    const query = this.workspaceModel.findById(workspaceId);
    const workspace = await (query && typeof query.exec === 'function' ? query.exec() : query);
    if (!workspace) {
      throw new NotFoundException('Workspace not found or inactive');
    }

    const plan = (workspace.plan || 'free').toLowerCase();
    let planDoc: SubscriptionPlanDocument | null = null;
    if (this.planModel) {
      try {
        planDoc = await this.planModel.findOne({ planId: plan }).exec();
      } catch (err: any) {
        this.logger.warn(`[AiUsageService] Plan lookup error for ${plan}: ${err.message}`);
      }
    }

    const limit = planDoc ? (planDoc.aiMonthlyTokenLimit ?? 0) : await this.getMonthlyLimit(plan);

    if (limit <= 0) {
      throw new ForbiddenException(
        `AI features are not available on the Free plan. Please upgrade to Growth (500,000 tokens/mo) or Enterprise (5,000,000 tokens/mo) to unlock AI capabilities.`
      );
    }

    // Atomic month check
    const currentMonth = new Date().toISOString().slice(0, 7);
    let totalTokens = 0;
    let totalCost = 0;

    if (workspace.aiUsageCycle?.currentCycleMonth === currentMonth) {
      totalTokens = workspace.aiUsageCycle.monthlyTokensUsed || 0;
      totalCost = workspace.aiUsageCycle.monthlyCostUsd || 0;
    } else {
      const usage = await this.getMonthlyUsage(workspaceId);
      totalTokens = usage.totalTokens;
      totalCost = usage.totalCost;
    }

    const projectedUsage = totalTokens + estimatedTokens;

    if (projectedUsage > limit) {
      throw new ForbiddenException(
        `Monthly AI token limit reached (${totalTokens.toLocaleString()} / ${limit.toLocaleString()} tokens used on ${plan} plan). Please upgrade your subscription tier for additional capacity.`
      );
    }

    // Spend cap check: workspace custom override ?? plan default cap
    const spendCap = (workspace as any)?.aiSettings?.monthlyCapUsd ?? planDoc?.aiMonthlySpendCapUsd ?? 0;
    if (spendCap > 0 && totalCost >= spendCap) {
      throw new ForbiddenException(
        `Monthly AI spend ceiling reached ($${totalCost.toFixed(2)} / $${spendCap.toFixed(2)} USD). Please increase your workspace spend cap or upgrade your subscription plan.`
      );
    }

    return {
      allowed: true,
      remainingTokens: Math.max(0, limit - projectedUsage),
      limit,
      currentUsage: totalTokens,
      projectedUsage,
    };
  }

  /**
   * Records an AI usage event into the database with token counts and calculated cost.
   * Atomically increments workspace monthly cycle counters.
   */
  async recordUsage(dto: RecordAiUsageDto): Promise<AiUsageEventDocument> {
    const promptTokens = Math.max(0, dto.promptTokens || 0);
    const completionTokens = Math.max(0, dto.completionTokens || 0);
    const modelLower = (dto.model || '').toLowerCase();

    // Model specific rate table ($ per token)
    let promptRate = 0.000000075; // $0.075 / 1M (Gemini 1.5/2.0 Flash)
    let completionRate = 0.00000030; // $0.30 / 1M (Gemini 1.5/2.0 Flash)

    if (modelLower.includes('pro')) {
      promptRate = 0.00000125; // $1.25 / 1M
      completionRate = 0.0000050; // $5.00 / 1M
    } else if (modelLower.includes('embedding')) {
      promptRate = 0.000000025; // $0.025 / 1M
      completionRate = 0.0;
    } else if (modelLower.includes('whisper')) {
      promptRate = 0.000006;
      completionRate = 0.0;
    }

    const calculatedCost =
      dto.estimatedCost !== undefined
        ? dto.estimatedCost
        : Number(((promptTokens * promptRate) + (completionTokens * completionRate)).toFixed(6));

    const event = await (this.aiUsageModel as any).create({
      workspaceId: dto.workspaceId,
      feature: dto.feature,
      model: dto.model,
      promptTokens,
      completionTokens,
      estimatedCost: calculatedCost,
      flaggedForReview: dto.flaggedForReview || false,
      flagReason: dto.flagReason || null,
      actionStatus: 'pending',
    });

    // Atomic update to workspace cycle usage
    const currentMonth = new Date().toISOString().slice(0, 7);
    const totalTokens = promptTokens + completionTokens;

    this.workspaceModel
      .updateOne(
        {
          _id: dto.workspaceId,
          'aiUsageCycle.currentCycleMonth': currentMonth,
        },
        {
          $inc: {
            'aiUsageCycle.monthlyTokensUsed': totalTokens,
            'aiUsageCycle.monthlyCostUsd': calculatedCost,
          },
        },
      )
      .exec()
      .then(async (res) => {
        if (res.matchedCount === 0) {
          await this.workspaceModel.updateOne(
            { _id: dto.workspaceId },
            {
              $set: {
                'aiUsageCycle.currentCycleMonth': currentMonth,
                'aiUsageCycle.monthlyTokensUsed': totalTokens,
                'aiUsageCycle.monthlyCostUsd': calculatedCost,
              },
            },
          ).exec();
        }
      })
      .catch((err) => {
        this.logger.warn(`[AiUsageService] Could not atomically increment workspace cycle usage: ${err.message}`);
      });

    return event;
  }
}
