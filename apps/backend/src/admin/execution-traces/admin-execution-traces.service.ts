import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ExecutionTrace,
  ExecutionTraceDocument,
  TRACE_CATEGORIES,
  TRACE_STATUSES,
} from '../../database/schemas/execution-trace.schema.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { escapeRegExp } from '../../common/utils/regex.util.js';

export interface QueryTracesParams {
  page?: number;
  limit?: number;
  workspaceId?: string;
  category?: string;
  status?: string;
  search?: string;
  from?: string;
  to?: string;
}

@Injectable()
export class AdminExecutionTracesService {
  constructor(
    @InjectModel(ExecutionTrace.name)
    private readonly traceModel: Model<ExecutionTraceDocument>,
    @InjectModel(Workspace.name)
    private readonly workspaceModel: Model<WorkspaceDocument>,
  ) {}

  async listTraces(params: QueryTracesParams) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 25));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = {};

    if (params.workspaceId && params.workspaceId.trim()) {
      filter.workspaceId = params.workspaceId.trim();
    }
    if (params.category && (TRACE_CATEGORIES as readonly string[]).includes(params.category)) {
      filter.category = params.category;
    }
    if (params.status && (TRACE_STATUSES as readonly string[]).includes(params.status)) {
      filter.status = params.status;
    }
    if (params.from || params.to) {
      filter.startedAt = {};
      if (params.from) {
        const d = new Date(params.from);
        if (!isNaN(d.getTime())) filter.startedAt.$gte = d;
      }
      if (params.to) {
        const d = new Date(params.to);
        if (!isNaN(d.getTime())) filter.startedAt.$lte = d;
      }
      if (Object.keys(filter.startedAt).length === 0) {
        delete filter.startedAt;
      }
    }

    if (params.search && params.search.trim()) {
      const rx = new RegExp(escapeRegExp(params.search.trim()), 'i');
      filter.$or = [
        { traceId: rx },
        { correlationId: rx },
        { title: rx },
        { operation: rx },
        { actorPhone: rx },
        { waMessageId: rx },
        { messageId: rx },
        { conversationId: rx },
        { errorMessage: rx },
        { workspaceName: rx },
      ];
    }

    const [total, rawTraces, summaryAgg] = await Promise.all([
      this.traceModel.countDocuments(filter),
      this.traceModel
        .find(filter, {
          traceId: 1,
          correlationId: 1,
          workspaceId: 1,
          workspaceName: 1,
          category: 1,
          operation: 1,
          title: 1,
          status: 1,
          source: 1,
          actorPhone: 1,
          messageId: 1,
          waMessageId: 1,
          conversationId: 1,
          flowId: 1,
          campaignId: 1,
          errorMessage: 1,
          tags: 1,
          startedAt: 1,
          completedAt: 1,
          durationMs: 1,
          stepCount: 1,
          'steps.stepIndex': 1,
          'steps.stepId': 1,
          'steps.stage': 1,
          'steps.name': 1,
          'steps.component': 1,
          'steps.status': 1,
          'steps.durationMs': 1,
        })
        .sort({ startedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      this.traceModel.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            success: { $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] } },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
            partial: { $sum: { $cond: [{ $eq: ['$status', 'partial'] }, 1, 0] } },
            running: { $sum: { $cond: [{ $eq: ['$status', 'running'] }, 1, 0] } },
            avgDurationMs: { $avg: '$durationMs' },
          },
        },
      ]),
    ]);

    const traces = (rawTraces || []).map((t: any) => ({
      ...t,
      steps: Array.isArray(t.steps)
        ? [...t.steps].sort((a: any, b: any) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0))
        : [],
    }));

    const summary = summaryAgg?.[0] || {
      total: 0,
      success: 0,
      failed: 0,
      partial: 0,
      running: 0,
      avgDurationMs: 0,
    };

    return {
      items: traces,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        total: summary.total || 0,
        success: summary.success || 0,
        failed: summary.failed || 0,
        partial: summary.partial || 0,
        running: summary.running || 0,
        avgDurationMs: summary.avgDurationMs ? Math.round(summary.avgDurationMs) : 0,
      },
    };
  }

  async getWorkspacesFilterOptions() {
    const workspaces = await this.workspaceModel
      .find({}, { _id: 1, name: 1, slug: 1 })
      .sort({ name: 1 })
      .limit(200)
      .lean();
    return workspaces.map((w: any) => ({
      id: w._id.toString(),
      name: w.name,
      slug: w.slug,
    }));
  }

  async getTraceById(traceId: string) {
    const trace = await this.traceModel.findOne({ traceId }).lean();
    if (!trace) {
      throw new NotFoundException(`Execution trace '${traceId}' not found`);
    }

    const sortedSteps = Array.isArray((trace as any).steps)
      ? [...(trace as any).steps].sort(
          (a: any, b: any) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0),
        )
      : [];

    let workspaceInfo: any = null;
    if ((trace as any).workspaceId && /^[0-9a-fA-F]{24}$/.test(String((trace as any).workspaceId))) {
      workspaceInfo = await this.workspaceModel
        .findById((trace as any).workspaceId, { name: 1, slug: 1, plan: 1 })
        .lean()
        .catch(() => null);
    }

    return {
      ...trace,
      workspaceName: (trace as any).workspaceName || workspaceInfo?.name || null,
      workspaceSlug: workspaceInfo?.slug || null,
      steps: sortedSteps,
    };
  }

  async cleanupTraces(olderThanHours?: number) {
    const hours = Number(olderThanHours);
    if (Number.isFinite(hours) && hours > 0) {
      const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
      const res = await this.traceModel.deleteMany({ startedAt: { $lt: cutoff } });
      return {
        deletedCount: res.deletedCount || 0,
        olderThanHours: hours,
      };
    }

    const res = await this.traceModel.deleteMany({});
    return {
      deletedCount: res.deletedCount || 0,
      olderThanHours: 0,
    };
  }
}
