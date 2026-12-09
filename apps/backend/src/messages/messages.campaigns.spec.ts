jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException } from '@nestjs/common';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';
import { QueueService } from '../queues/queue.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { Contact } from '../database/schemas/contact.schema.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { Message } from '../database/schemas/message.schema.js';
import { ErrorRetryLog } from '../database/schemas/error-retry-log.schema.js';
import { Campaign } from '../database/schemas/campaign.schema.js';
import { Flow } from '../database/schemas/flow.schema.js';
import { CampaignFlowSession } from '../database/schemas/campaign-flow-session.schema.js';
import { ApiKey } from '../database/schemas/api-key.schema.js';

describe('MessagesController & MessagesService (Campaigns + Visual Flow + API Key Integration)', () => {
  let controller: MessagesController;
  let service: MessagesService;

  const mockVisualFlow = {
    _id: 'flow_visual_1',
    workspaceId: 'ws_123',
    name: 'Order Tracking Visual Flow',
    targetWebhookIds: ['wh_flow_default'],
    externalWebhookUrls: ['https://orders.example.com/events'],
    nodes: [
      { id: 'n1', type: 'trigger', data: { label: 'Start', triggerType: 'any_message' }, position: { x: 0, y: 0 } },
      {
        id: 'n2',
        type: 'api_call',
        data: {
          label: 'Fetch Order Details',
          method: 'GET',
          url: 'https://api.shop.example.com/orders/{{vars.orderId}}',
          authType: 'bearer',
          authToken: 'shop_token',
          responseMapping: { orderStatus: 'data.status' },
        },
        position: { x: 0, y: 100 },
      },
      {
        id: 'n3',
        type: 'send_message',
        data: {
          label: 'Send Order Update',
          templateName: 'order_status_alert',
          messageText: 'Order {{vars.orderId}} is {{api.orderStatus}}',
        },
        position: { x: 0, y: 200 },
      },
    ],
    edges: [
      { id: 'e1-2', source: 'n1', target: 'n2' },
      { id: 'e2-3', source: 'n2', target: 'n3' },
    ],
  };

  const mockCampaignDoc = {
    _id: 'camp_created_1',
    workspaceId: 'ws_123',
    name: 'API Order Notification',
    campaignMode: 'conversational_flow',
    flowId: 'flow_visual_1',
    status: 'processing',
    totalTargeted: 1,
    targetWebhookIds: ['wh_flow_default', 'wh_crm'],
    externalWebhookUrls: ['https://orders.example.com/events'],
  };

  const mockContactModel = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation((dto) =>
      Promise.resolve({ _id: 'contact_auto_1', ...dto }),
    ),
  };

  const mockCampaignModel = {
    create: jest.fn().mockResolvedValue(mockCampaignDoc),
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        skip: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([mockCampaignDoc]),
          }),
        }),
        lean: jest.fn().mockResolvedValue([mockCampaignDoc]),
      }),
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([mockCampaignDoc]),
      }),
    }),
    countDocuments: jest.fn().mockResolvedValue(1),
    findOne: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(mockCampaignDoc),
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: 'camp_created_1' }),
      }),
    }),
  };

  const mockFlowModel = {
    findOne: jest.fn().mockResolvedValue(mockVisualFlow),
  };

  const mockSessionModel = {
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ status: 'active' }, { status: 'completed' }]),
      }),
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              _id: 'sess_1',
              campaignId: 'camp_created_1',
              flowId: 'flow_visual_1',
              contactPhone: '919876543210',
              status: 'completed',
              collectedAnswers: { n3: { stepId: 'n3', answer: 'Received', answeredAt: new Date() } },
              externalContext: { orderId: 'ORD-777' },
              apiContext: { orderStatus: 'Out for Delivery' },
            },
          ]),
        }),
      }),
    }),
  };

  const mockQueueService = {
    addJob: jest.fn().mockResolvedValue({ id: 'job_1' }),
  };

  const mockSocketGateway = {
    emitToWorkspace: jest.fn(),
  };

  const mockSubscriptionLockService = {
    assertFeatureAccess: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MessagesController],
      providers: [
        MessagesService,
        { provide: getModelToken(Workspace.name), useValue: {} },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(Conversation.name), useValue: {} },
        { provide: getModelToken(Message.name), useValue: { countDocuments: jest.fn().mockResolvedValue(0) } },
        { provide: getModelToken(ErrorRetryLog.name), useValue: {} },
        { provide: getModelToken(Campaign.name), useValue: mockCampaignModel },
        { provide: getModelToken(Flow.name), useValue: mockFlowModel },
        { provide: getModelToken(CampaignFlowSession.name), useValue: mockSessionModel },
        { provide: getModelToken(ApiKey.name), useValue: {} },
        { provide: QueueService, useValue: mockQueueService },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: SubscriptionLockService, useValue: mockSubscriptionLockService },
      ],
    }).compile();

    controller = module.get<MessagesController>(MessagesController);
    service = module.get<MessagesService>(MessagesService);
  });

  it('should launch a Visual Flow campaign via POST /api/messages/campaign with API key and auto-resolve recipients', async () => {
    const req: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_1', name: 'Shopify Sync', scopes: ['send', 'read'] },
    };

    const res = await controller.launchCampaignSingularAlias(req, {
      name: 'API Order Notification',
      flowId: 'flow_visual_1',
      recipients: [
        { phone: '+919876543210', name: 'Aarav', variables: { orderId: 'ORD-777' } },
      ],
      externalContext: { source: 'shopify' },
      targetWebhookIds: ['wh_crm'],
    });

    expect(mockSubscriptionLockService.assertFeatureAccess).toHaveBeenCalledWith('ws_123', PlatformFeature.API_KEYS);
    expect(mockSubscriptionLockService.assertFeatureAccess).toHaveBeenCalledWith('ws_123', PlatformFeature.BROADCASTING);
    expect(mockFlowModel.findOne).toHaveBeenCalledWith({ _id: 'flow_visual_1', workspaceId: 'ws_123' });
    expect(mockContactModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ws_123', phone: '+919876543210', name: 'Aarav' }),
    );
    expect(mockCampaignModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws_123',
        flowId: 'flow_visual_1',
        campaignMode: 'conversational_flow',
        triggeredBy: 'api_key',
        apiKeyId: 'key_1',
        targetWebhookIds: expect.arrayContaining(['wh_flow_default', 'wh_crm']),
        flow: expect.objectContaining({
          startStepId: 'n3',
          sourceFlowId: 'flow_visual_1',
          steps: expect.arrayContaining([
            expect.objectContaining({
              id: 'n3',
              templateName: 'order_status_alert',
              apiCall: expect.objectContaining({
                enabled: true,
                url: 'https://api.shop.example.com/orders/{{vars.orderId}}',
              }),
            }),
          ]),
        }),
      }),
    );
    expect(mockQueueService.addJob).toHaveBeenCalled();
    expect(res.data).toEqual(
      expect.objectContaining({
        campaignId: 'camp_created_1',
        flowId: 'flow_visual_1',
        campaignMode: 'conversational_flow',
      }),
    );
  });

  it('should enforce API key scopes on launch and query endpoints', async () => {
    const readOnlyReq: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_ro', name: 'ReadOnly', scopes: ['read'] },
    };
    await expect(
      controller.launchCampaign(readOnlyReq, { templateName: 'promo', contactIds: ['c1'] }),
    ).rejects.toThrow(ForbiddenException);

    const sendOnlyReq: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_so', name: 'SendOnly', scopes: ['send'] },
    };
    await expect(controller.listCampaigns(sendOnlyReq)).rejects.toThrow(ForbiddenException);
    await expect(controller.getCampaignSessions(sendOnlyReq, 'camp_created_1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('should list campaigns, get details with session summary, and query collected answers', async () => {
    const req: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_1', name: 'CRM Sync', scopes: ['read'] },
    };

    const listRes = await controller.listCampaigns(req, 'processing', 'conversational_flow');
    expect(listRes.data).toHaveLength(1);
    expect(listRes.meta.total).toBe(1);

    const detailsRes = await controller.getCampaignDetails(req, 'camp_created_1');
    expect(detailsRes.data.sessionSummary).toEqual({
      total: 2,
      active: 1,
      completed: 1,
      timed_out: 0,
      cancelled: 0,
    });

    const sessionsRes = await controller.getCampaignSessions(req, 'camp_created_1');
    expect(sessionsRes.data).toHaveLength(1);
    expect(sessionsRes.data[0].collectedAnswers.n3.answer).toBe('Received');
    expect(sessionsRes.data[0].apiContext.orderStatus).toBe('Out for Delivery');
    expect(sessionsRes.data[0].campaignName).toBe('API Order Notification');
  });
});
