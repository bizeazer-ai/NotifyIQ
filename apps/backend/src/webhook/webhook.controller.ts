import { Controller, Get, Post, Query, Headers, Req, Res, HttpCode, HttpStatus, UnauthorizedException, BadRequestException, InternalServerErrorException, Optional } from '@nestjs/common';
import type { Response } from 'express';
import crypto from 'crypto';
import { env } from '@notifyiq/config';
import { verifyMetaSignature } from '../lib/utils/metaSignature.js';
import { QueueService, QueueName } from '../queues/queue.service.js';
import { ExecutionTraceService } from '../execution-traces/execution-trace.service.js';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
  body: any;
}

export function extractMetaJobId(body: any): string | undefined {
  try {
    const entry = body?.entry?.[0];
    const change = entry?.changes?.[0];
    const val = change?.value;

    // Inbound message wamid
    const msgId = val?.messages?.[0]?.id;
    if (msgId) {
      return `meta_msg_${msgId}`;
    }

    // Message status update (sent, delivered, read, failed)
    const status = val?.statuses?.[0];
    if (status?.id) {
      const statusKey = status.status || 'unknown';
      const timestamp = status.timestamp || '';
      return `meta_status_${status.id}_${statusKey}_${timestamp}`;
    }

    // Message template status update
    if (change?.field === 'message_template_status_update') {
      const tplId = val?.message_template_id || val?.id;
      const evt = val?.event || '';
      if (tplId) {
        return `meta_tpl_${tplId}_${evt}`;
      }
    }

    // WhatsApp Flow lifecycle status update (PUBLISHED, THROTTLED, BLOCKED, DEPRECATED)
    if (change?.field === 'flows') {
      const flowId = val?.flow_id || '';
      const newStatus = val?.new_status || val?.status || '';
      const evt = val?.event || '';
      if (flowId) {
        return `meta_flow_${flowId}_${newStatus}_${evt}`;
      }
    }

    // WhatsApp Flow lifecycle status update (PUBLISHED, THROTTLED, BLOCKED, DEPRECATED)
    if (change?.field === 'flows') {
      const flowId = val?.flow_id || '';
      const newStatus = val?.new_status || val?.status || '';
      const evt = val?.event || '';
      if (flowId) {
        return `meta_flow_${flowId}_${newStatus}_${evt}_${Date.now()}`;
      }
    }

    // Fallback: SHA-256 hash of payload ensures deterministic deduplication during Meta retry storms
    if (body) {
      const hash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').substring(0, 32);
      return `meta_event_${hash}`;
    }
  } catch {
    // If extraction fails, fallback to undefined
  }
  return undefined;
}

@Controller('api/waba/webhook')
export class WebhookController {
  constructor(
    private readonly queueService: QueueService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  @Get()
  verifyWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.challenge') challenge: string,
    @Query('hub.verify_token') token: string,
    @Res() res: Response,
  ) {
    console.log('[WebhookController] Received Meta verification handshake request');

    const verifyToken = env.META_WEBHOOK_VERIFY_TOKEN;

    if (mode === 'subscribe' && token === verifyToken) {
      console.log('[WebhookController] Webhook verified successfully');
      return res.status(HttpStatus.OK).send(challenge);
    } else {
      console.error('[WebhookController] Webhook verification failed. Token mismatch.');
      return res.status(HttpStatus.FORBIDDEN).send('Verification token mismatch');
    }
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Req() req: RequestWithRawBody,
    @Headers('x-hub-signature-256') signature: string,
  ) {
    const startTime = Date.now();
    console.log('[WebhookController] Received WABA event webhook notification');

    const deterministicJobId = extractMetaJobId(req.body);
    const firstChange = req.body?.entry?.[0]?.changes?.[0];
    const firstVal = firstChange?.value;
    const isInboundMessage = Array.isArray(firstVal?.messages) && firstVal.messages.length > 0;
    const rawSender = firstVal?.messages?.[0]?.from || firstVal?.statuses?.[0]?.recipient_id || null;
    const actorPhone = rawSender ? (String(rawSender).startsWith('+') ? String(rawSender) : `+${rawSender}`) : null;
    const waMessageId = firstVal?.messages?.[0]?.id || firstVal?.statuses?.[0]?.id || null;

    const traceId = this.traceService
      ? await this.traceService.startTrace({
          category: isInboundMessage ? 'inbound_message' : 'webhook_inbound',
          operation: isInboundMessage
            ? 'meta.webhook.inbound_message'
            : `meta.webhook.${firstChange?.field || 'event'}`,
          title: isInboundMessage
            ? `Inbound WhatsApp Message${actorPhone ? ` from ${actorPhone}` : ''}`
            : `Meta Webhook (${firstChange?.field || 'messages/status'})`,
          correlationId: deterministicJobId || null,
          source: 'webhook_controller',
          actorPhone,
          waMessageId,
          httpMethod: 'POST',
          endpoint: '/api/waba/webhook',
          requestPayload: req.body,
          tags: [firstChange?.field || 'meta_webhook', isInboundMessage ? 'inbound' : 'status_or_meta'],
        })
      : undefined;

    // Skip signature check in development if flag is set, but default to strict check
    const isMock = process.env.MOCK_SERVICES === 'true';
    if (!isMock) {
      if (!signature) {
        console.error('[WebhookController] Missing signature header');
        await this.traceService?.recordStep(
          {
            stage: 'webhook_ingest',
            name: 'Verify Meta X-Hub-Signature-256',
            component: 'WebhookController',
            status: 'failed',
            summary: 'Missing X-Hub-Signature-256 header',
            input: { hasSignature: false, hasRawBody: Boolean(req.rawBody) },
            error: 'Missing signature header',
          },
          traceId,
        );
        await this.traceService?.completeTrace(traceId, {
          status: 'failed',
          errorMessage: 'Missing signature header',
        });
        throw new UnauthorizedException('Missing signature header');
      }

      if (!req.rawBody) {
        console.error('[WebhookController] Missing raw body buffer');
        await this.traceService?.recordStep(
          {
            stage: 'webhook_ingest',
            name: 'Verify Meta X-Hub-Signature-256',
            component: 'WebhookController',
            status: 'failed',
            summary: 'Missing raw request body buffer',
            input: { hasSignature: true, hasRawBody: false },
            error: 'Raw request body is required for signature verification',
          },
          traceId,
        );
        await this.traceService?.completeTrace(traceId, {
          status: 'failed',
          errorMessage: 'Raw request body is required for signature verification',
        });
        throw new BadRequestException('Raw request body is required for signature verification');
      }

      const isValid = verifyMetaSignature(req.rawBody, signature);
      if (!isValid) {
        console.error('[WebhookController] Invalid webhook signature');
        await this.traceService?.recordStep(
          {
            stage: 'webhook_ingest',
            name: 'Verify Meta X-Hub-Signature-256',
            component: 'WebhookController',
            status: 'failed',
            summary: 'Invalid HMAC-SHA256 signature',
            input: { rawBodyBytes: req.rawBody.length },
            error: 'Invalid signature',
          },
          traceId,
        );
        await this.traceService?.completeTrace(traceId, {
          status: 'failed',
          errorMessage: 'Invalid signature',
        });
        throw new UnauthorizedException('Invalid signature');
      }

      await this.traceService?.recordStep(
        {
          stage: 'webhook_ingest',
          name: 'Verify Meta X-Hub-Signature-256',
          component: 'WebhookController',
          status: 'success',
          summary: 'Signature verified',
          input: { rawBodyBytes: req.rawBody.length },
          output: { verified: true },
        },
        traceId,
      );
    } else {
      console.log('[WebhookController] Running in mock/dev mode. Skipping webhook signature verification.');
      await this.traceService?.recordStep(
        {
          stage: 'webhook_ingest',
          name: 'Verify Meta X-Hub-Signature-256',
          component: 'WebhookController',
          status: 'skipped',
          summary: 'Skipped in MOCK_SERVICES mode',
          input: { mockMode: true },
          output: { verified: 'skipped' },
        },
        traceId,
      );
    }

    // Delegate payload asynchronously to BullMQ with deterministic jobId to prevent retry storms
    try {
      await this.queueService.addJob(
        QueueName.WEBHOOK_PROCESSOR,
        'process-meta-event',
        req.body,
        deterministicJobId,
      );
      await this.traceService?.recordStep(
        {
          stage: 'queue_enqueue',
          name: 'Enqueue Webhook Processor Job',
          component: 'WebhookController',
          status: 'success',
          summary: `Enqueued ${deterministicJobId || 'job'} into ${QueueName.WEBHOOK_PROCESSOR}`,
          input: {
            queue: QueueName.WEBHOOK_PROCESSOR,
            jobName: 'process-meta-event',
            jobId: deterministicJobId,
            payload: req.body,
          },
          output: { queued: true, ackMs: Date.now() - startTime, response: { success: true } },
        },
        traceId,
      );
    } catch (err: any) {
      console.error('[WebhookController] Failed to enqueue webhook job:', err);
      await this.traceService?.recordStep(
        {
          stage: 'queue_enqueue',
          name: 'Enqueue Webhook Processor Job',
          component: 'WebhookController',
          status: 'failed',
          summary: `Failed to enqueue job: ${err.message}`,
          input: { queue: QueueName.WEBHOOK_PROCESSOR, jobId: deterministicJobId },
          error: err,
        },
        traceId,
      );
      await this.traceService?.completeTrace(traceId, {
        status: 'failed',
        errorMessage: err.message,
      });
      throw new InternalServerErrorException('Failed to enqueue webhook processing job. Meta will retry.');
    }

    const duration = Date.now() - startTime;
    console.log(`[WebhookController] Acknowledged webhook in ${duration}ms`);

    // Return instant 200 OK
    return { success: true };
  }
}
