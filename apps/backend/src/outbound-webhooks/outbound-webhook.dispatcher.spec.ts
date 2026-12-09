import crypto from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { OutboundWebhookDispatcher } from './outbound-webhook.dispatcher.js';
import { OutboundWebhooksService } from './outbound-webhook.service.js';
import { assertSafeExternalUrl } from './url-safety.js';

jest.mock('../lib/utils/encryption.js', () => ({
  encrypt: jest.fn((val: string) => `enc:${val}`),
  decrypt: jest.fn((val: string) => val.replace(/^enc:/, '')),
}));

describe('OutboundWebhookDispatcher & Multi-App Webhook Safety', () => {
  const workspaceId = '507f1f77bcf86cd799439011';
  const whId1 = '507f1f77bcf86cd799439021';
  const whId2 = '507f1f77bcf86cd799439022';

  let mockWebhookModel: any;
  let mockSubscriptionLock: any;
  let dispatcher: OutboundWebhookDispatcher;
  let service: OutboundWebhooksService;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockWebhookModel = {
      find: jest.fn().mockResolvedValue([]),
      findById: jest.fn(),
      findByIdAndUpdate: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockImplementation((doc) =>
        Promise.resolve({ _id: whId1, ...doc }),
      ),
    };
    mockSubscriptionLock = {
      hasFeatureAccess: jest.fn().mockResolvedValue(true),
      assertFeatureAccess: jest.fn().mockResolvedValue(true),
    };

    dispatcher = new OutboundWebhookDispatcher(mockWebhookModel, mockSubscriptionLock);
    service = new OutboundWebhooksService(mockWebhookModel, dispatcher, mockSubscriptionLock);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('should block localhost, private RFC1918, and cloud metadata URLs (SSRF)', async () => {
    await expect(assertSafeExternalUrl('http://localhost:5000/hook')).rejects.toThrow(/SSRF_BLOCKED/);
    await expect(assertSafeExternalUrl('http://127.0.0.1/admin')).rejects.toThrow(/SSRF_BLOCKED/);
    await expect(assertSafeExternalUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow(/SSRF_BLOCKED/);
    await expect(assertSafeExternalUrl('http://10.0.0.5/internal')).rejects.toThrow(/SSRF_BLOCKED/);
    await expect(assertSafeExternalUrl('http://192.168.1.1/router')).rejects.toThrow(/SSRF_BLOCKED/);
    await expect(assertSafeExternalUrl('file:///etc/passwd')).rejects.toThrow(/SSRF_BLOCKED/);
  });

  it('should reject SSRF URLs when registering an outbound webhook', async () => {
    await expect(
      service.register(workspaceId, {
        description: 'Unsafe Local Hook',
        url: 'http://127.0.0.1:8080/webhook',
        events: ['flow.executed'],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should dispatch HMAC-SHA256 signed payloads to multiple targeted webhooks and external URLs', async () => {
    const endpoint1 = {
      _id: whId1,
      workspaceId,
      url: 'https://erp.example.com/webhooks/notifyiq',
      secret: 'enc:secret_one',
      events: ['campaign.flow_completed'],
      isActive: true,
      failureCount: 0,
    };
    const endpoint2 = {
      _id: whId2,
      workspaceId,
      url: 'https://analytics.example.com/events',
      secret: 'enc:secret_two',
      events: ['*'],
      isActive: true,
      failureCount: 0,
    };

    mockWebhookModel.find.mockResolvedValue([endpoint1, endpoint2]);

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
    });
    global.fetch = fetchMock as any;

    const result = await dispatcher.dispatchEvent(
      workspaceId,
      'campaign.flow_completed',
      { campaignId: 'camp_1', orderId: 'ORD-99' },
      {
        targetWebhookIds: [whId1, whId2],
        externalWebhookUrls: ['https://crm-partner.example.com/ingest'],
      },
    );

    expect(result.deliveredCount).toBe(3);
    expect(result.failedCount).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Verify HMAC-SHA256 signature on endpoint1 call
    const endpoint1Call = fetchMock.mock.calls.find(
      ([u]: [string]) => u === 'https://erp.example.com/webhooks/notifyiq',
    );
    expect(endpoint1Call).toBeDefined();
    const [, firstOpts] = endpoint1Call!;
    const expectedSig =
      'sha256=' +
      crypto.createHmac('sha256', 'secret_one').update(firstOpts.body).digest('hex');
    expect(firstOpts.headers['X-NotifyIQ-Signature-256']).toBe(expectedSig);
    expect(firstOpts.headers['X-NotifyIQ-Event']).toBe('campaign.flow_completed');
  });

  it('should record SSRF failure for unsafe externalWebhookUrls without crashing valid deliveries', async () => {
    const endpoint1 = {
      _id: whId1,
      workspaceId,
      url: 'https://valid-app.example.com/hook',
      secret: 'enc:secret_valid',
      events: ['flow.api_completed'],
      isActive: true,
      failureCount: 0,
    };
    mockWebhookModel.find.mockResolvedValue([endpoint1]);
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 202 }) as any;

    const result = await dispatcher.dispatchEvent(
      workspaceId,
      'flow.api_completed',
      { flowId: 'flow_1' },
      {
        targetWebhookIds: [whId1],
        externalWebhookUrls: ['http://169.254.169.254/latest/meta-data'],
      },
    );

    expect(result.deliveredCount).toBe(1);
    expect(result.failedCount).toBe(1);
    const blocked = result.deliveries.find((d) => d.url.includes('169.254.169.254'));
    expect(blocked?.status).toBe('failed');
    expect(blocked?.error).toContain('SSRF_BLOCKED');
  });
});
