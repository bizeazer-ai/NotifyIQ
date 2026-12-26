import { Injectable, Logger, OnModuleInit, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QueueService, QueueName, UnifiedWorker } from '../queue.service.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { InboundMessageListener } from './listeners/inbound-message.listener.js';
import { MessageStatusListener } from './listeners/message-status.listener.js';
import { TemplateStatusListener } from './listeners/template-status.listener.js';
import { AccountUpdateListener } from './listeners/account-update.listener.js';
import { FlowStatusListener } from './listeners/flow-status.listener.js';
import { ExecutionTraceService } from '../../execution-traces/execution-trace.service.js';
import { extractMetaJobId } from '../../webhook/webhook.controller.js';

/**
 * WebhookWorker
 *
 * Thin orchestrator worker for the WEBHOOK_PROCESSOR queue.
 * Parses incoming raw Meta Cloud API webhook payloads and delegates
 * processing to dedicated modular listeners:
 *
 *   1. InboundMessageListener  → val.messages
 *   2. MessageStatusListener   → val.statuses
 *   3. TemplateStatusListener  → change.field === 'message_template_status_update'
 *   4. AccountUpdateListener   → change.field === 'account_update'
 */
@Injectable()
export class WebhookWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebhookWorker.name);
  private worker: UnifiedWorker;
  private readonly workspaceCache = new Map<string, { doc: WorkspaceDocument | null; expiresAt: number }>();
  private static readonly WORKSPACE_CACHE_TTL_MS = 30_000;

  private async resolveWorkspace(phoneNumberId?: string, wabaAccountId?: string): Promise<WorkspaceDocument | null> {
    const cacheKey = `${phoneNumberId || ''}:${wabaAccountId || ''}`;
    const cached = this.workspaceCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.doc;
    }

    let workspace: WorkspaceDocument | null = null;
    if (phoneNumberId) {
      const q: any = this.workspaceModel.findOne({ 'waba.phoneNumberId': phoneNumberId });
      workspace = typeof q?.lean === 'function' ? await q.lean() : await q;
    }
    if (!workspace && wabaAccountId) {
      const q: any = this.workspaceModel.findOne({ 'waba.businessAccountId': wabaAccountId });
      workspace = typeof q?.lean === 'function' ? await q.lean() : await q;
    }

    if (this.workspaceCache.size > 1000) {
      const oldest = this.workspaceCache.keys().next().value;
      if (oldest) this.workspaceCache.delete(oldest);
    }
    this.workspaceCache.set(cacheKey, {
      doc: workspace,
      expiresAt: Date.now() + WebhookWorker.WORKSPACE_CACHE_TTL_MS,
    });
    return workspace;
  }

  constructor(
    private readonly queueService: QueueService,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    private readonly inboundMessageListener: InboundMessageListener,
    private readonly messageStatusListener: MessageStatusListener,
    private readonly templateStatusListener: TemplateStatusListener,
    private readonly accountUpdateListener: AccountUpdateListener,
    @Optional() private readonly flowStatusListener?: FlowStatusListener,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  onModuleInit() {
    this.worker = this.queueService.createWorker(
      QueueName.WEBHOOK_PROCESSOR,
      async (job: any) => {
        const payload = job.data;
        this.logger.log(`[WebhookWorker] Processing raw webhook event: ${job.id}`);

        const correlationId = job?.id || extractMetaJobId(payload) || null;
        const firstChange = payload?.entry?.[0]?.changes?.[0];
        const firstVal = firstChange?.value;
        const isInbound = Array.isArray(firstVal?.messages) && firstVal.messages.length > 0;

        const runWorker = async (traceId?: string) => {
          await this.traceService?.recordStep(
            {
              stage: 'worker_pickup',
              name: 'WebhookWorker Picked Up Job',
              component: 'WebhookWorker',
              status: 'success',
              summary: `Processing BullMQ job ${job.id || correlationId || 'unknown'}`,
              input: { jobId: job.id, correlationId, entriesCount: payload?.entry?.length || 0 },
              output: { pickedUp: true },
            },
            traceId,
          );

          const entries = payload?.entry || [];
          let handledCount = 0;

          for (const entry of entries) {
            const changes = entry.changes || [];
            for (const change of changes) {
              const val = change.value;
              if (!val) continue;

              // 1. Resolve workspace by phoneNumberId or entry.id (WABA ID) via 30s cache
              const phoneNumberId = val.metadata?.phone_number_id;
              const wabaAccountId = entry.id || val.waba_id;

              const workspace = await this.resolveWorkspace(phoneNumberId, wabaAccountId);

              if (!workspace) {
                this.logger.warn(`[WebhookWorker] Unknown WABA webhook event (Phone: ${phoneNumberId || 'none'}, WABA: ${wabaAccountId || 'none'})`);
                await this.traceService?.recordStep(
                  {
                    stage: 'workspace_lookup',
                    name: 'Resolve Workspace by WABA / Phone ID',
                    component: 'WebhookWorker',
                    status: 'warning',
                    summary: `No matching workspace for phoneNumberId=${phoneNumberId || 'none'}, wabaId=${wabaAccountId || 'none'}`,
                    input: { phoneNumberId, wabaAccountId },
                    output: { matched: false },
                  },
                  traceId,
                );
                continue;
              }

              await this.traceService?.updateTraceMeta(traceId, {
                workspaceId: workspace._id.toString(),
                workspaceName: (workspace as any).name || null,
              });

              await this.traceService?.recordStep(
                {
                  stage: 'workspace_lookup',
                  name: 'Resolve Workspace by WABA / Phone ID',
                  component: 'WebhookWorker',
                  status: 'success',
                  summary: `Matched workspace "${(workspace as any).name || workspace._id.toString()}"`,
                  input: { phoneNumberId, wabaAccountId },
                  output: {
                    workspaceId: workspace._id.toString(),
                    workspaceName: (workspace as any).name || null,
                    field: change.field || 'messages',
                  },
                },
                traceId,
              );

              // 1. Inbound messages (text, media, interactive)
              if (val.messages && val.messages.length > 0) {
                handledCount++;
                await this.inboundMessageListener.handle(val, workspace);
              }

              // 2. Message status updates (sent, delivered, read, failed)
              if (val.statuses && val.statuses.length > 0) {
                handledCount++;
                await this.messageStatusListener.handle(val, workspace);
              }

              // 3. Message template status updates (APPROVED, REJECTED, PAUSED, etc.)
              if (change.field === 'message_template_status_update') {
                handledCount++;
                await this.templateStatusListener.handle(change, workspace);
              }

              // 4. WABA account health & quality updates
              if (change.field === 'account_update') {
                handledCount++;
                await this.accountUpdateListener.handle(change, workspace);
              }

              // 5. WhatsApp Flows lifecycle updates (PUBLISHED, THROTTLED, BLOCKED, DEPRECATED)
              if (change.field === 'flows' && this.flowStatusListener) {
                handledCount++;
                await this.flowStatusListener.handle(change, workspace);
              }
            }
          }

          return { success: true, handledCount };
        };

        if (!this.traceService) {
          return runWorker();
        }

        return this.traceService.continueOrStartTrace(
          correlationId,
          {
            category: isInbound ? 'inbound_message' : 'webhook_inbound',
            operation: isInbound
              ? 'meta.webhook.inbound_message'
              : `meta.webhook.${firstChange?.field || 'event'}`,
            title: isInbound ? 'Inbound WhatsApp Message' : `Meta Webhook (${firstChange?.field || 'event'})`,
            source: 'webhook_worker',
            requestPayload: payload,
          },
          async (traceId) => {
            try {
              const result = await runWorker(traceId);
              await this.traceService!.completeTrace(traceId, {
                status: 'success',
                responsePayload: result,
              });
              return result;
            } catch (err: any) {
              await this.traceService!.completeTrace(traceId, {
                status: 'failed',
                errorMessage: err?.message || 'WebhookWorker failed',
              });
              throw err;
            }
          },
        );
      },
      { concurrency: 20 },
    );

    this.worker.on('completed', (job) => {
      this.logger.log(`[WebhookWorker] Raw payload processing completed for job: ${job.id}`);
    });

    this.worker.on('failed', (job, err) => {
      this.logger.error(`[WebhookWorker] Processing failed for job ${job?.id}: ${err.message}`);
    });
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
      this.logger.log('[WebhookWorker] Closed connection');
    }
  }

  /**
   * Helper delegate method for backwards compatibility with tests and callers
   */
  async evaluateAndExecuteAutoReply(
    workspace: WorkspaceDocument,
    conversation: any,
    contact: any,
    userQuery: string,
  ): Promise<void> {
    return this.inboundMessageListener.runAutoReply(
      workspace,
      conversation,
      contact,
      userQuery,
    );
  }
}
