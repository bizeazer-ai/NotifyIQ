import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import crypto from 'crypto';
import { OutboundWebhook, OutboundWebhookDocument, OutboundWebhookEventType } from '../database/schemas/outbound-webhook.schema.js';
import { decrypt } from '../lib/utils/encryption.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';
import { assertSafeExternalUrl } from './url-safety.js';
import { ExecutionTraceService } from '../execution-traces/execution-trace.service.js';

export interface WebhookEventEnvelope {
  event: OutboundWebhookEventType;
  workspaceId: string;
  timestamp: string;
  version: '1';
  data: Record<string, any>;
}

export interface DispatchEventOptions {
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
  externalWebhookSecret?: string;
  includeSubscribed?: boolean;
}

export interface WebhookDeliveryAttempt {
  webhookId?: string;
  url: string;
  status: 'success' | 'failed';
  statusCode?: number | null;
  error?: string | null;
  durationMs?: number;
}

export interface DispatchEventResult {
  event: OutboundWebhookEventType;
  deliveredCount: number;
  failedCount: number;
  skippedReason?: string;
  deliveries: WebhookDeliveryAttempt[];
}

const MAX_FAILURES_BEFORE_DISABLE = 50;
const DELIVERY_TIMEOUT_MS = 10_000;

@Injectable()
export class OutboundWebhookDispatcher {
  private readonly logger = new Logger(OutboundWebhookDispatcher.name);

  constructor(
    @InjectModel(OutboundWebhook.name)
    private readonly webhookModel: Model<OutboundWebhookDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) { }

  /**
   * Dispatches a typed, enriched event to active registered endpoints for a workspace
   * and/or explicitly targeted webhooks / external URLs.
   * Each registered endpoint payload is HMAC-SHA256 signed and delivered with a 10s timeout.
   * Endpoints with 50+ consecutive failures are auto-disabled.
   */
  async dispatchEvent(
    workspaceId: string,
    event: OutboundWebhookEventType,
    data: Record<string, any>,
    options?: DispatchEventOptions,
  ): Promise<DispatchEventResult> {
    if (this.subscriptionLockService) {
      const allowed = await this.subscriptionLockService.hasFeatureAccess(
        workspaceId,
        PlatformFeature.OUTBOUND_WEBHOOKS,
      );
      if (!allowed) {
        this.logger.debug(
          `[Dispatcher] Skipping outbound webhook dispatch for workspace ${workspaceId}: Outbound webhooks locked for plan`,
        );
        return {
          event,
          deliveredCount: 0,
          failedCount: 0,
          skippedReason: 'subscription_locked',
          deliveries: [],
        };
      }
    }

    const endpointMap = new Map<string, OutboundWebhookDocument>();
    const hasExplicitTargets = Array.isArray(options?.targetWebhookIds) && options.targetWebhookIds.length > 0;

    if (hasExplicitTargets) {
      const validIds = options!.targetWebhookIds!
        .map((id) => String(id).trim())
        .filter((id) => Types.ObjectId.isValid(id));

      if (validIds.length > 0) {
        const targeted = await this.webhookModel.find({
          workspaceId,
          isActive: true,
          _id: { $in: validIds },
        });
        for (const ep of targeted || []) {
          endpointMap.set(ep._id.toString(), ep);
        }
      }
    }

    if (!hasExplicitTargets || options?.includeSubscribed) {
      const subscribed = await this.webhookModel.find({
        workspaceId,
        isActive: true,
        $or: [{ events: '*' }, { events: event }],
      });
      for (const ep of subscribed || []) {
        endpointMap.set(ep._id.toString(), ep);
      }
    }

    const endpoints = Array.from(endpointMap.values());
    const externalUrls = Array.from(
      new Set(
        (options?.externalWebhookUrls || [])
          .map((u) => (typeof u === 'string' ? u.trim() : ''))
          .filter(Boolean),
      ),
    );

    if (endpoints.length === 0 && externalUrls.length === 0) {
      await this.traceService?.recordStep({
        stage: 'outbound_webhook',
        name: `Outbound Webhook: ${event}`,
        component: 'OutboundWebhookDispatcher',
        status: 'skipped',
        summary: `No active webhook endpoints subscribed to ${event}`,
        input: { workspaceId, event },
        output: { deliveredCount: 0, failedCount: 0 },
      });
      return {
        event,
        deliveredCount: 0,
        failedCount: 0,
        deliveries: [],
      };
    }

    const envelope: WebhookEventEnvelope = {
      event,
      workspaceId,
      timestamp: new Date().toISOString(),
      version: '1',
      data,
    };

    const executeDeliveries = async (traceId?: string): Promise<DispatchEventResult> => {
      const rawBody = JSON.stringify(envelope);

      const tasks: Array<Promise<WebhookDeliveryAttempt>> = [
        ...endpoints.map((endpoint) => this.deliverToEndpoint(endpoint, rawBody, event, envelope, traceId)),
        ...externalUrls.map((url) =>
          this.deliverToExternalUrl(url, rawBody, event, options?.externalWebhookSecret, envelope, traceId),
        ),
      ];

      const settled = await Promise.allSettled(tasks);
      const deliveries: WebhookDeliveryAttempt[] = settled.map((res, idx) => {
        if (res.status === 'fulfilled') {
          return res.value;
        }
        return {
          url: idx < endpoints.length ? endpoints[idx].url : externalUrls[idx - endpoints.length],
          status: 'failed',
          statusCode: null,
          error: res.reason?.message || 'Unknown dispatch error',
        };
      });

      const deliveredCount = deliveries.filter((d) => d.status === 'success').length;
      const failedCount = deliveries.filter((d) => d.status === 'failed').length;

      return {
        event,
        deliveredCount,
        failedCount,
        deliveries,
      };
    };

    if (!this.traceService) {
      return executeDeliveries();
    }

    const activeTraceId = this.traceService.getActiveTraceId();
    if (activeTraceId) {
      return executeDeliveries(activeTraceId);
    }

    return this.traceService.withTrace(
      {
        category: 'webhook_outbound',
        operation: `outbound_webhook.${event}`,
        title: `Outbound Webhook: ${event} (${endpoints.length + externalUrls.length} target${endpoints.length + externalUrls.length === 1 ? '' : 's'})`,
        workspaceId,
        source: 'outbound_webhook_dispatcher',
        requestPayload: envelope,
        tags: [event],
      },
      async (traceId) => {
        const res = await executeDeliveries(traceId);
        if (res.failedCount > 0 && res.deliveredCount === 0) {
          await this.traceService!.updateTraceMeta(traceId, {
            status: 'failed',
            errorMessage: res.deliveries.map((d) => d.error).filter(Boolean).join('; '),
          });
        } else if (res.failedCount > 0) {
          await this.traceService!.updateTraceMeta(traceId, { status: 'partial' });
        }
        return res;
      },
    );
  }

  private async deliverToEndpoint(
    endpoint: OutboundWebhookDocument,
    rawBody: string,
    event: OutboundWebhookEventType,
    envelope?: WebhookEventEnvelope,
    traceId?: string,
  ): Promise<WebhookDeliveryAttempt> {
    const startTime = Date.now();
    let secret: string;
    try {
      secret = decrypt(endpoint.secret);
    } catch (err: any) {
      this.logger.error(`[Dispatcher] Failed to decrypt secret for endpoint ${endpoint._id}: ${err.message}`);
      const failAttempt: WebhookDeliveryAttempt = {
        webhookId: endpoint._id.toString(),
        url: endpoint.url,
        status: 'failed',
        statusCode: null,
        error: `Secret decryption failed: ${err.message}`,
        durationMs: Date.now() - startTime,
      };
      await this.traceService?.recordStep(
        {
          stage: 'outbound_webhook',
          name: `POST Webhook (${event}) → ${endpoint.url}`,
          component: 'OutboundWebhookDispatcher',
          status: 'failed',
          durationMs: failAttempt.durationMs,
          summary: failAttempt.error,
          input: { url: endpoint.url, webhookId: endpoint._id.toString(), event, payload: envelope },
          error: err,
        },
        traceId,
      );
      return failAttempt;
    }

    const signature =
      'sha256=' +
      crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

    let statusCode: number | null = null;
    let deliveryError: string | null = null;
    let responsePreview: string | null = null;
    let success = false;

    try {
      await assertSafeExternalUrl(endpoint.url);
      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-NotifyIQ-Signature-256': signature,
          'X-NotifyIQ-Event': event,
          'User-Agent': 'NotifyIQ-Webhooks/1.0',
        },
        body: rawBody,
        redirect: 'manual',
        signal: controller.signal,
      });

      statusCode = response.status;
      success = response.ok; // 2xx
      if (typeof (response as any).text === 'function') {
        responsePreview = await (response as any).text().catch(() => null);
      }
      if (!success) {
        deliveryError = `HTTP ${statusCode}`;
      }
    } catch (err: any) {
      deliveryError = err.name === 'AbortError' ? 'Timeout after 10s' : err.message;
    } finally {
      clearTimeout(timeoutHandle);
    }

    const durationMs = Date.now() - startTime;
    await this.traceService?.recordStep(
      {
        stage: 'outbound_webhook',
        name: `POST Webhook (${event}) → ${endpoint.url}`,
        component: 'OutboundWebhookDispatcher',
        status: success ? 'success' : 'failed',
        durationMs,
        summary: success ? `HTTP ${statusCode} (${durationMs}ms)` : `${deliveryError || 'Delivery failed'} (${durationMs}ms)`,
        input: {
          url: endpoint.url,
          webhookId: endpoint._id.toString(),
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-NotifyIQ-Event': event,
            'X-NotifyIQ-Signature-256': '[REDACTED]',
          },
          payload: envelope,
        },
        output: {
          status: success ? 'success' : 'failed',
          statusCode,
          responseBody: responsePreview,
          durationMs,
        },
        error: deliveryError,
        metadata: { url: endpoint.url, statusCode, event },
      },
      traceId,
    );

    // Persist delivery result and manage failure counter
    const failureCount = success ? 0 : (endpoint.failureCount || 0) + 1;
    const shouldDisable = failureCount >= MAX_FAILURES_BEFORE_DISABLE;

    try {
      await this.webhookModel.findByIdAndUpdate(endpoint._id, {
        failureCount,
        isActive: shouldDisable ? false : endpoint.isActive,
        lastDelivery: {
          status: success ? 'success' : 'failed',
          statusCode,
          at: new Date(),
          error: deliveryError,
        },
      });

      if (success) {
        this.logger.debug(`[Dispatcher] Delivered ${event} to ${endpoint.url} → ${statusCode}`);
      } else {
        this.logger.warn(
          `[Dispatcher] Failed to deliver to ${endpoint.url}: ${deliveryError} (failures: ${failureCount}${shouldDisable ? ', auto-disabled' : ''})`,
        );
      }
    } catch (dbErr: any) {
      this.logger.error(`[Dispatcher] Failed to update delivery status for endpoint ${endpoint._id}: ${dbErr.message}`);
    }

    return {
      webhookId: endpoint._id.toString(),
      url: endpoint.url,
      status: success ? 'success' : 'failed',
      statusCode,
      error: deliveryError,
      durationMs: Date.now() - startTime,
    };
  }

  private async deliverToExternalUrl(
    url: string,
    rawBody: string,
    event: OutboundWebhookEventType,
    secret?: string,
    envelope?: WebhookEventEnvelope,
    traceId?: string,
  ): Promise<WebhookDeliveryAttempt> {
    const startTime = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

    let statusCode: number | null = null;
    let deliveryError: string | null = null;
    let responsePreview: string | null = null;
    let success = false;

    try {
      await assertSafeExternalUrl(url);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-NotifyIQ-Event': event,
        'User-Agent': 'NotifyIQ-Webhooks/1.0',
      };
      if (secret) {
        headers['X-NotifyIQ-Signature-256'] =
          'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: rawBody,
        redirect: 'manual',
        signal: controller.signal,
      });

      statusCode = response.status;
      success = response.ok;
      if (typeof (response as any).text === 'function') {
        responsePreview = await (response as any).text().catch(() => null);
      }
      if (!success) {
        deliveryError = `HTTP ${statusCode}`;
      }
    } catch (err: any) {
      deliveryError = err.name === 'AbortError' ? 'Timeout after 10s' : err.message;
    } finally {
      clearTimeout(timeoutHandle);
    }

    const durationMs = Date.now() - startTime;
    await this.traceService?.recordStep(
      {
        stage: 'outbound_webhook',
        name: `POST External Webhook (${event}) → ${url}`,
        component: 'OutboundWebhookDispatcher',
        status: success ? 'success' : 'failed',
        durationMs,
        summary: success ? `HTTP ${statusCode} (${durationMs}ms)` : `${deliveryError || 'Delivery failed'} (${durationMs}ms)`,
        input: {
          url,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-NotifyIQ-Event': event,
            ...(secret ? { 'X-NotifyIQ-Signature-256': '[REDACTED]' } : {}),
          },
          payload: envelope,
        },
        output: {
          status: success ? 'success' : 'failed',
          statusCode,
          responseBody: responsePreview,
          durationMs,
        },
        error: deliveryError,
        metadata: { url, statusCode, event },
      },
      traceId,
    );

    return {
      url,
      status: success ? 'success' : 'failed',
      statusCode,
      error: deliveryError,
      durationMs,
    };
  }
}
