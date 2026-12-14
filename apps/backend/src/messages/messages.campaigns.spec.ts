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
import { QueueService, QueueName } from '../queues/queue.service.js';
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
import { WhatsappFlow } from '../database/schemas/whatsapp-flow.schema.js';
import {
  WhatsappFlowDispatch,
  WhatsappFlowSubmission,
} from '../database/schemas/whatsapp-flow-submission.schema.js';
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

  const mockWhatsappFlowDoc = {
    _id: 'wf_form_1',
    workspaceId: 'ws_123',
    metaFlowId: 'meta_wf_101',
    name: 'Order Feedback Form',
    status: 'PUBLISHED',
  };

  const mockWhatsappFlowModel = {
    findOne: jest.fn().mockResolvedValue(mockWhatsappFlowDoc),
  };

  const mockWhatsappFlowDispatches = [
    { _id: 'disp_1', campaignId: 'camp_created_1', status: 'submitted', flowToken: 'niq_tok_1', contactPhone: '+919876543210' },
    { _id: 'disp_2', campaignId: 'camp_created_1', status: 'sent', flowToken: 'niq_tok_2', contactPhone: '+919876543211' },
  ];

  const mockWhatsappFlowSubmissions = [
    {
      _id: 'sub_1',
      campaignId: 'camp_created_1',
      whatsappFlowId: 'wf_form_1',
      flowToken: 'niq_tok_1',
      contactPhone: '+919876543210',
      responses: { rating: '5', comment: 'Fast delivery' },
      webhookDeliveries: [{ webhookId: 'wh_crm', url: 'https://crm.example.com/hook', status: 'success', statusCode: 200 }],
      submittedAt: new Date(),
    },
  ];

  const mockWhatsappFlowDispatchModel = {
    find: jest.fn().mockImplementation(() => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockWhatsappFlowDispatches),
      }),
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockWhatsappFlowDispatches),
        }),
      }),
    })),
  };

  const mockWhatsappFlowSubmissionModel = {
    find: jest.fn().mockImplementation(() => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(mockWhatsappFlowSubmissions),
      }),
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(mockWhatsappFlowSubmissions),
        }),
      }),
    })),
  };

  const mockSessionModel: any = {
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 0 }),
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

  const mockQueueService: any = {
    addJob: jest.fn().mockResolvedValue({ id: 'job_1' }),
    getQueue: jest.fn().mockReturnValue(undefined),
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
        { provide: getModelToken(WhatsappFlow.name), useValue: mockWhatsappFlowModel },
        { provide: getModelToken(WhatsappFlowDispatch.name), useValue: mockWhatsappFlowDispatchModel },
        { provide: getModelToken(WhatsappFlowSubmission.name), useValue: mockWhatsappFlowSubmissionModel },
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

  it('should launch a WhatsApp Flow Form campaign via API key with multi-app webhook targets', async () => {
    const req: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_wf_1', name: 'ERP Sync', scopes: ['send', 'read'] },
    };

    mockCampaignModel.create.mockResolvedValueOnce({
      _id: 'camp_wf_1',
      workspaceId: 'ws_123',
      name: 'Order Survey Form Blast',
      campaignMode: 'whatsapp_flow',
      whatsappFlowId: 'wf_form_1',
      whatsappFlowDispatchType: 'template',
      status: 'processing',
      totalTargeted: 1,
    });

    const res = await controller.launchCampaign(req, {
      name: 'Order Survey Form Blast',
      campaignMode: 'whatsapp_flow',
      whatsappFlowId: 'wf_form_1',
      whatsappFlowConfig: {
        templateName: 'order_survey_flow_tpl',
        languageCode: 'en_US',
        ctaText: 'Share Feedback',
        initialScreen: 'SURVEY_SCREEN',
        initialData: { store: 'NotifyIQ Store' },
      },
      recipients: [
        { phone: '+919876543210', name: 'Priya', variables: { orderId: 'ORD-900' } },
      ],
      externalContext: { sourceApp: 'shopify' },
      targetWebhookIds: ['wh_crm', 'wh_erp'],
      externalWebhookUrls: ['https://analytics.example.com/hook'],
      webhookTargets: [{ name: 'Billing App', url: 'https://billing.example.com/webhook' }],
    });

    expect(mockWhatsappFlowModel.findOne).toHaveBeenCalledWith({
      _id: 'wf_form_1',
      workspaceId: 'ws_123',
    });
    expect(mockCampaignModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws_123',
        campaignMode: 'whatsapp_flow',
        whatsappFlowId: 'wf_form_1',
        whatsappFlowDispatchType: 'template',
        whatsappFlowConfig: expect.objectContaining({
          templateName: 'order_survey_flow_tpl',
          ctaText: 'Share Feedback',
          initialScreen: 'SURVEY_SCREEN',
          initialData: { store: 'NotifyIQ Store' },
        }),
        targetWebhookIds: ['wh_crm', 'wh_erp'],
        externalWebhookUrls: expect.arrayContaining([
          'https://analytics.example.com/hook',
          'https://billing.example.com/webhook',
        ]),
        triggeredBy: 'api_key',
        apiKeyId: 'key_wf_1',
      }),
    );
    expect(mockQueueService.addJob).toHaveBeenCalledWith(
      QueueName.CAMPAIGN,
      'execute-campaign',
      expect.objectContaining({
        campaignId: 'camp_wf_1',
        campaignMode: 'whatsapp_flow',
        whatsappFlowId: 'wf_form_1',
        whatsappFlowDispatchType: 'template',
      }),
      undefined,
      undefined,
    );
    expect(res.data).toEqual(
      expect.objectContaining({
        campaignId: 'camp_wf_1',
        campaignMode: 'whatsapp_flow',
        whatsappFlowId: 'wf_form_1',
        whatsappFlowDispatchType: 'template',
      }),
    );
  });

  it('should reject whatsapp_flow campaign launch without whatsappFlowId and enforce read scope on flow-submissions', async () => {
    const sendReq: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_send', name: 'Sender', scopes: ['send'] },
    };

    await expect(
      controller.launchCampaign(sendReq, {
        campaignMode: 'whatsapp_flow',
        recipientPhones: ['+919876543210'],
      }),
    ).rejects.toThrow('whatsappFlowId is required');

    await expect(
      controller.getCampaignFlowSubmissions(sendReq, 'camp_created_1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should return WhatsApp Flow submission & dispatch summary via GET /api/messages/campaigns/:campaignId/flow-submissions', async () => {
    const req: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_read', name: 'Reader', scopes: ['read'] },
    };

    const res = await controller.getCampaignFlowSubmissions(req, 'camp_created_1');

    expect(res.data.summary).toEqual({
      dispatched: 2,
      sent: 1,
      submitted: 1,
      expired: 0,
      submissionsCount: 1,
      responseRate: 50,
    });
    expect(res.data.dispatches).toHaveLength(2);
    expect(res.data.submissions).toHaveLength(1);
    expect(res.data.submissions[0].responses).toEqual({ rating: '5', comment: 'Fast delivery' });

    const listRes = await controller.listCampaigns(req);
    expect(listRes.data[0].flowSubmissionSummary).toEqual({
      dispatched: 2,
      sent: 1,
      submitted: 1,
      expired: 0,
      submissionsCount: 1,
    });
  });

  it('should cancel a campaign, remove matching queued jobs, and cancel active sessions via POST /api/messages/campaigns/:campaignId/cancel', async () => {
    const cancelReq: any = {
      workspaceId: 'ws_123',
      apiKey: { id: 'key_send', name: 'Sender', scopes: ['send'] },
    };
    const mockRemove = jest.fn().mockResolvedValue(undefined);
    const mockQueue = {
      getJobs: jest.fn().mockResolvedValue([
        { data: { campaignId: 'camp_cancel_1' }, remove: mockRemove },
        { data: { campaignId: 'other_camp' }, remove: jest.fn() },
      ]),
    };
    mockQueueService.getQueue = jest.fn().mockReturnValue(mockQueue);

    const mockCampaignDoc = {
      _id: 'camp_cancel_1',
      workspaceId: 'ws_123',
      status: 'processing',
      save: jest.fn().mockResolvedValue(true),
    };
    mockCampaignModel.findOne.mockResolvedValueOnce(mockCampaignDoc);
    mockSessionModel.updateMany = jest.fn().mockResolvedValue({ modifiedCount: 3 });

    const res = await controller.cancelCampaign(cancelReq, 'camp_cancel_1');

    expect(mockCampaignDoc.status).toBe('cancelled');
    expect(mockCampaignDoc.save).toHaveBeenCalled();
    expect(mockRemove).toHaveBeenCalledTimes(1);
    expect(mockSessionModel.updateMany).toHaveBeenCalledWith(
      { workspaceId: 'ws_123', campaignId: 'camp_cancel_1', status: 'active' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'cancelled' }) }),
    );
    expect(res.data).toEqual(
      expect.objectContaining({
        cancelledSessionsCount: 3,
        removedQueuedJobs: 1,
      }),
    );
  });
});
