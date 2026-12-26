jest.mock('@notifyiq/config', () => ({
  env: {
    DB_URI: 'mongodb://localhost:27017/notifyiq_test',
  },
}));

import { ExecutionTraceService } from './execution-trace.service.js';
import { sanitizeTracePayload, sanitizeStringSecrets } from './payload-sanitizer.js';

describe('ExecutionTraceService & Payload Sanitizer', () => {
  it('should redact sensitive tokens, secrets, headers, and query params', () => {
    const input = {
      accessToken: 'EAAGm0PX4ZCpsBA...',
      authorization: 'Bearer secret_jwt_token_123',
      webhookUrl: 'https://api.example.com/hook?access_token=abc123&mode=live',
      nested: {
        secret: 'my_hmac_secret',
        safeField: 'hello world',
      },
    };

    const sanitized = sanitizeTracePayload(input);
    expect(sanitized.accessToken).toBe('[REDACTED]');
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.webhookUrl).toContain('access_token=[REDACTED]');
    expect(sanitized.webhookUrl).toContain('mode=live');
    expect(sanitized.nested.secret).toBe('[REDACTED]');
    expect(sanitized.nested.safeField).toBe('hello world');

    expect(sanitizeStringSecrets('Authorization: Bearer abc.def.ghi')).toBe(
      'Authorization: Bearer [REDACTED]',
    );
  });

  it('should track trace steps across AsyncLocalStorage, nested runStep, and correlationId resume', async () => {
    const docs = new Map<string, any>();

    const mockTraceModel: any = {
      create: jest.fn(async (doc: any) => {
        const stored = { ...doc, steps: [...(doc.steps || [])] };
        docs.set(doc.traceId, stored);
        return stored;
      }),
      updateOne: jest.fn(async (query: any, update: any) => {
        const doc = docs.get(query.traceId);
        if (!doc) return { matchedCount: 0 };
        if (update.$set) {
          Object.assign(doc, update.$set);
        }
        if (update.$push?.steps) {
          doc.steps.push(update.$push.steps);
        }
        if (update.$inc?.stepCount) {
          doc.stepCount = (doc.stepCount || 0) + update.$inc.stepCount;
        }
        return { matchedCount: 1 };
      }),
      findOne: jest.fn((query: any) => {
        const match = Array.from(docs.values()).find(
          (d) =>
            (query.traceId && d.traceId === query.traceId) ||
            (query.correlationId && d.correlationId === query.correlationId),
        );
        return {
          sort: () => ({
            select: () => ({
              lean: async () => match || null,
            }),
            lean: async () => match || null,
          }),
          lean: async () => match || null,
        };
      }),
    };

    const service = new ExecutionTraceService(mockTraceModel);

    // 1. Start trace in WebhookController
    const traceId = await service.startTrace({
      category: 'inbound_message',
      operation: 'meta.webhook.inbound_message',
      title: 'Inbound Message from +919876543210',
      correlationId: 'meta_msg_wamid_123',
      requestPayload: { entry: [{ id: 'waba_1' }], accessToken: 'top_secret' },
    });

    await service.recordStep(
      {
        stage: 'queue_enqueue',
        name: 'Enqueue Webhook Job',
        component: 'WebhookController',
        input: { jobId: 'meta_msg_wamid_123' },
        output: { queued: true },
      },
      traceId,
    );

    // 2. Continue trace later in WebhookWorker by correlationId
    await service.continueOrStartTrace(
      'meta_msg_wamid_123',
      {
        category: 'inbound_message',
        operation: 'fallback',
        title: 'Fallback',
      },
      async (resumedTraceId, resumed) => {
        expect(resumed).toBe(true);
        expect(resumedTraceId).toBe(traceId);

        const stepResult = await service.runStep(
          {
            stage: 'meta_api_call',
            name: 'Send Reply via Meta',
            component: 'MessagesService',
            input: { to: '+919876543210', body: 'Hi!' },
          },
          async () => {
            await service.recordStep({
              stage: 'prepare_context',
              name: 'Validate 24h Window',
              component: 'MessagesService',
              output: { valid: true },
            });
            return { waMessageId: 'wamid.reply_1' };
          },
        );

        expect(stepResult.waMessageId).toBe('wamid.reply_1');
        await service.completeTrace(resumedTraceId, {
          status: 'success',
          responsePayload: stepResult,
        });
      },
    );

    const saved = docs.get(traceId);
    expect(saved).toBeDefined();
    expect(saved.status).toBe('success');
    expect(saved.requestPayload.accessToken).toBe('[REDACTED]');
    expect(saved.steps.length).toBe(3);

    const sorted = [...saved.steps].sort((a, b) => a.stepIndex - b.stepIndex);
    expect(sorted[0].name).toBe('Enqueue Webhook Job');
    expect(sorted[1].name).toBe('Send Reply via Meta');
    expect(sorted[1].output).toEqual({ waMessageId: 'wamid.reply_1' });
    expect(sorted[2].name).toBe('Validate 24h Window');
    expect(sorted[2].parentStepId).toBe(sorted[1].stepId);
  });
});
