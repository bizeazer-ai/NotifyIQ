import { Injectable, OnModuleInit, OnModuleDestroy, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QueueService, QueueName, UnifiedWorker } from '../queue.service.js';
import { ErrorRetryLog, ErrorRetryLogDocument } from '../../database/schemas/error-retry-log.schema.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { Message, MessageDocument } from '../../database/schemas/message.schema.js';
import { decrypt } from '../../lib/utils/encryption.js';
import { ExecutionTraceService } from '../../execution-traces/execution-trace.service.js';

@Injectable()
export class ErrorRetryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ErrorRetryWorker.name);
  private worker: UnifiedWorker;

  constructor(
    private readonly queueService: QueueService,
    @InjectModel(ErrorRetryLog.name) private readonly errorRetryLogModel: Model<ErrorRetryLogDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  onModuleInit() {
    this.worker = this.queueService.createWorker(
      QueueName.ERROR_RETRY,
      async (job: any) => {
        const { errorRetryLogId } = job.data;
        if (!errorRetryLogId) return;

        this.logger.log(`[ErrorRetryWorker] Processing retry job for log: ${errorRetryLogId}`);
        const log = await this.errorRetryLogModel.findById(errorRetryLogId);
        if (!log || log.status === 'resolved' || log.status === 'failed') {
          return;
        }

        log.attemptCount += 1;
        log.status = 'retrying';
        await log.save();

        try {
          const workspace = await this.workspaceModel.findById(log.workspaceId);
          if (!workspace) {
            throw new Error(`Workspace ${log.workspaceId} not found`);
          }

          if (!workspace.waba || !workspace.waba.accessToken) {
            throw new Error(`Workspace ${log.workspaceId} WABA credentials are missing`);
          }

          let token = '';
          try {
            if (workspace.waba.accessToken.includes(':')) {
              token = decrypt(workspace.waba.accessToken);
            } else {
              token = workspace.waba.accessToken;
            }
          } catch (err: any) {
            throw new Error(`Failed to decrypt WABA access token for workspace ${log.workspaceId}: ${err.message}`);
          }

          if (!token) {
            throw new Error(`Workspace ${log.workspaceId} decrypted WABA access token is empty or invalid`);
          }

          let { phoneNumberId, to, type, body, template } = log.payload;
          if (!phoneNumberId) {
            phoneNumberId = workspace.waba.phoneNumberId;
          }
          if (!phoneNumberId) {
            throw new Error(`Workspace ${log.workspaceId} WABA phone number ID is missing`);
          }

          const metaUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;

          const requestBody: any = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: to.replace('+', ''),
            type,
          };
          if (type === 'text') {
            requestBody.text = { body };
          } else if (type === 'template') {
            requestBody.template = template;
          }

          const response = await fetch(metaUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody),
          });

          const data = (await response.json()) as any;

          await this.traceService?.withTrace(
            {
              category: 'error_retry',
              operation: 'meta.retry_message',
              title: `Error Retry Attempt #${log.attemptCount} → ${to}`,
              workspaceId: log.workspaceId?.toString(),
              actorPhone: to,
              messageId: log.messageId?.toString() || null,
              source: 'error_retry_worker',
              requestPayload: { errorRetryLogId, metaUrl, requestBody },
              tags: ['error_retry'],
            },
            async (traceId) => {
              const ok = Boolean(response.ok && data?.messages?.[0]?.id);
              await this.traceService!.recordStep(
                {
                  stage: 'error_retry_meta_call',
                  name: `POST Meta Graph API Retry (Attempt ${log.attemptCount}/${log.maxAttempts})`,
                  component: 'ErrorRetryWorker',
                  status: ok ? 'success' : 'failed',
                  summary: ok ? `Resolved → ${data.messages[0].id}` : `HTTP ${response.status}: ${data?.error?.message || 'Retry failed'}`,
                  input: { url: metaUrl, payload: requestBody },
                  output: { statusCode: response.status, body: data },
                  error: ok ? null : data?.error || `Meta API HTTP ${response.status}`,
                },
                traceId,
              );
              if (ok) {
                await this.traceService!.updateTraceMeta(traceId, {
                  waMessageId: data.messages[0].id,
                  responsePayload: { success: true, waMessageId: data.messages[0].id },
                });
              } else {
                await this.traceService!.updateTraceMeta(traceId, {
                  status: 'failed',
                  errorMessage: data?.error?.message || `Meta API HTTP ${response.status}`,
                });
              }
            },
          );

          if (!response.ok || !data.messages?.[0]?.id) {
            const errMsg = data.error?.message || `Meta API HTTP ${response.status}`;
            throw new Error(errMsg);
          }

          const waMessageId = data.messages[0].id;
          log.status = 'resolved';
          log.lastError = null;
          await log.save();

          if (log.messageId) {
            await this.messageModel.findByIdAndUpdate(log.messageId, {
              waMessageId,
              status: 'sent',
            });
          }

          this.logger.log(
            `[ErrorRetryWorker] Successfully dispatched retry for message ${log.messageId || ''} on attempt ${log.attemptCount}`,
          );
          return { success: true, waMessageId };
        } catch (err: any) {
          this.logger.warn(
            `[ErrorRetryWorker] Attempt ${log.attemptCount}/${log.maxAttempts} failed: ${err.message}`,
          );
          log.lastError = err.message;

          if (log.attemptCount >= log.maxAttempts) {
            log.status = 'failed';
            await log.save();
            if (log.messageId) {
              await this.messageModel.findByIdAndUpdate(log.messageId, { status: 'failed' });
            }
            this.logger.error(
              `[ErrorRetryWorker] Max attempts reached for retry ${log._id}. Marked failed.`,
            );
          } else {
            // Exponential backoff tiers: 1m, 5m, 15m, 60m
            const backoffMinutes = [1, 5, 15, 60][log.attemptCount - 1] || 60;
            const delayMs = backoffMinutes * 60 * 1000;
            log.status = 'pending';
            log.nextRetryAt = new Date(Date.now() + delayMs);
            await log.save();

            await this.queueService.addJob(
              QueueName.ERROR_RETRY,
              'retry-failed-meta-call',
              { errorRetryLogId: log._id.toString() },
              undefined,
              { delay: delayMs },
            );
          }
          throw err;
        }
      },
      {
        concurrency: 5,
      },
    );

    this.worker.on('completed', (job: any) => {
      this.logger.log(`[ErrorRetryWorker] Retry job completed: ${job.id}`);
    });

    this.worker.on('failed', (job: any, err: any) => {
      this.logger.warn(`[ErrorRetryWorker] Retry job failed: ${job?.id} - ${err?.message}`);
    });
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
      this.logger.log('[ErrorRetryWorker] Closed worker');
    }
  }
}
