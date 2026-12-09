jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { CampaignFlowService } from './campaign-flow.service.js';
import { CampaignFlowSession } from '../database/schemas/campaign-flow-session.schema.js';
import { Campaign } from '../database/schemas/campaign.schema.js';
import { ExtractedLead } from '../database/schemas/extracted-lead.schema.js';
import { Contact } from '../database/schemas/contact.schema.js';
import { MessagesService } from '../messages/messages.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { OutboundWebhookDispatcher } from '../outbound-webhooks/outbound-webhook.dispatcher.js';
import { FlowExecutionEngine } from './flow-execution.engine.js';

describe('CampaignFlowService', () => {
  let service: CampaignFlowService;

  const mockSession: any = {
    _id: 'session_123',
    campaignId: 'camp_123',
    workspaceId: 'ws_123',
    contactPhone: '919876543210',
    contactName: 'Rohit Sharma',
    currentStepId: 'step_1',
    status: 'active',
    collectedAnswers: {},
    stepHistory: [
      {
        stepId: 'step_1',
        templateName: 'survey_q1',
        sentAt: new Date(),
      },
    ],
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    save: jest.fn().mockResolvedValue(true),
  };

  const mockCampaign: any = {
    _id: 'camp_123',
    name: 'Customer Feedback Questionnaire',
    workspaceId: 'ws_123',
    campaignMode: 'conversational_flow',
    languageCode: 'en_US',
    status: 'processing',
    flow: {
      startStepId: 'step_1',
      timeoutHours: 24,
      steps: [
        {
          id: 'step_1',
          title: 'Rating Question',
          templateName: 'survey_q1',
          languageCode: 'en_US',
          transitions: [
            {
              conditionType: 'button_click',
              matchValue: 'btn_satisfied',
              nextStepId: 'step_2',
              actionTag: 'satisfied_customer',
            },
            {
              conditionType: 'button_click',
              matchValue: 'btn_unsatisfied',
              nextStepId: 'step_2',
              actionTag: 'churn_risk',
            },
          ],
        },
        {
          id: 'step_2',
          title: 'Feedback Details',
          templateName: 'survey_q2',
          languageCode: 'en_US',
          transitions: [
            {
              conditionType: 'any_reply',
              nextStepId: 'step_3',
            },
          ],
        },
        {
          id: 'step_3',
          title: 'Final Confirmation',
          templateName: 'survey_thankyou',
          languageCode: 'en_US',
          transitions: [], // Terminal step
        },
      ],
    },
  };

  const mockLead: any = {
    _id: 'lead_123',
    workspaceId: 'ws_123',
    contactPhone: '919876543210',
    questionResponses: [],
    category: 'general',
    save: jest.fn().mockResolvedValue(true),
  };

  const mockSessionModel: any = {
    create: jest.fn().mockResolvedValue(mockSession),
    findOne: jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue(mockSession),
    }),
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    countDocuments: jest.fn().mockResolvedValue(0), // Default: 0 remaining -> triggers campaign completion
  };

  const mockCampaignModel: any = {
    findById: jest.fn().mockResolvedValue(mockCampaign),
    findByIdAndUpdate: jest.fn().mockResolvedValue(true),
    findOne: jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue(null),
    }),
  };

  const mockLeadModel: any = {
    findOne: jest.fn().mockResolvedValue(mockLead),
  };

  const mockContactModel: any = {
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([]),
      }),
    }),
  };

  const mockMessagesService: any = {
    sendTemplateMessage: jest.fn().mockResolvedValue({
      waMessageId: 'wamid.HBgLMTIzNDU2Nzg5',
    }),
    sendTextMessage: jest.fn().mockResolvedValue({
      waMessageId: 'wamid.text_123',
    }),
  };

  const mockSocketGateway: any = {
    emitToWorkspace: jest.fn(),
  };

  const mockDispatcher: any = {
    dispatchEvent: jest.fn().mockResolvedValue({
      event: 'campaign.flow_started',
      deliveredCount: 2,
      failedCount: 0,
      deliveries: [
        { webhookId: 'wh_1', url: 'https://crm.example.com/hook', status: 'success', statusCode: 200 },
        { url: 'https://erp.example.com/hook', status: 'success', statusCode: 202 },
      ],
    }),
  };

  const mockFlowExecutionEngine: any = {
    executeApiCallConfig: jest.fn().mockResolvedValue({
      ok: true,
      statusCode: 200,
      data: { orderId: 'ORD-9001', orderStatus: 'Shipped', itemsCount: 3 },
      mappedVariables: { orderStatus: 'Shipped', orderId: 'ORD-9001' },
      durationMs: 42,
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockSession.status = 'active';
    mockSession.currentStepId = 'step_1';
    mockSession.expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
    mockSession.collectedAnswers = {};
    mockSession.stepHistory = [
      {
        stepId: 'step_1',
        templateName: 'survey_q1',
        sentAt: new Date(),
      },
    ];

    mockCampaign.status = 'processing';
    mockCampaignModel.findById.mockResolvedValue(mockCampaign);

    mockLead.questionResponses = [];
    mockLead.category = 'general';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignFlowService,
        { provide: getModelToken(CampaignFlowSession.name), useValue: mockSessionModel },
        { provide: getModelToken(Campaign.name), useValue: mockCampaignModel },
        { provide: getModelToken(ExtractedLead.name), useValue: mockLeadModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: MessagesService, useValue: mockMessagesService },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: OutboundWebhookDispatcher, useValue: mockDispatcher },
        { provide: FlowExecutionEngine, useValue: mockFlowExecutionEngine },
      ],
    }).compile();

    service = module.get<CampaignFlowService>(CampaignFlowService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('startFlowForRecipient', () => {
    it('should return null if campaign has no valid flow definition', async () => {
      const invalidCamp = { ...mockCampaign, flow: null };
      const result = await service.startFlowForRecipient('ws_123', invalidCamp, '+919876543210');
      expect(result).toBeNull();
    });

    it('should return null if startStepId does not match any step', async () => {
      const invalidCamp = {
        ...mockCampaign,
        flow: { ...mockCampaign.flow, startStepId: 'non_existent_step' },
      };
      const result = await service.startFlowForRecipient('ws_123', invalidCamp, '+919876543210');
      expect(result).toBeNull();
    });

    it('should cancel existing active sessions and dispatch initial step template', async () => {
      const result = await service.startFlowForRecipient('ws_123', mockCampaign, '+919876543210', 'Rohit Sharma');

      expect(mockSessionModel.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
          status: 'active',
        }),
        { $set: { status: 'cancelled' } },
      );

      expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          to: '+919876543210',
          templateName: 'survey_q1',
        }),
      );

      expect(mockSessionModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          campaignId: mockCampaign._id,
          workspaceId: 'ws_123',
          contactPhone: '919876543210',
          contactName: 'Rohit Sharma',
          currentStepId: 'step_1',
          status: 'active',
        }),
      );

      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'campaign:progress',
        expect.objectContaining({
          stepId: 'step_1',
        }),
      );

      expect(result).toBeDefined();
    });
  });

  describe('handleFlowInboundReply', () => {
    it('should suppress duplicate execution when concurrency lock collision occurs', async () => {
      (service as any).inMemoryLocks.add('lock:flow:ws_123:919876543210');

      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', 'btn_satisfied');

      expect(handled).toBe(true);
      expect(mockSessionModel.findOne).not.toHaveBeenCalled();
    });

    it('should return false if no active flow session is found for phone', async () => {
      mockSessionModel.findOne.mockReturnValueOnce({
        sort: jest.fn().mockResolvedValue(null),
      });

      const handled = await service.handleFlowInboundReply('ws_123', '+919999999999', 'Hello');
      expect(handled).toBe(false);
    });

    it('should mark session as timed_out, send expiry notice, and return true to suppress generic AI reply if session has expired', async () => {
      mockSession.expiresAt = new Date(Date.now() - 10000); // Expired

      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', 'btn_satisfied', 'btn_satisfied');

      expect(handled).toBe(true);
      expect(mockSession.status).toBe('timed_out');
      expect(mockSession.save).toHaveBeenCalled();
      expect(mockMessagesService.sendTextMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          body: expect.stringContaining('questionnaire has expired'),
        }),
      );
    });

    it('should handle concurrency burst collision gracefully and suppress duplicate processing', async () => {
      const p1 = service.handleFlowInboundReply('ws_123', '+919876543210', 'btn_satisfied', 'btn_satisfied');
      const p2 = service.handleFlowInboundReply('ws_123', '+919876543210', 'btn_satisfied', 'btn_satisfied');

      const [res1, res2] = await Promise.all([p1, p2]);
      expect(res1).toBe(true);
      expect(res2).toBe(true);
    });

    it('should match button_click transition, update CRM lead category, and advance to next step', async () => {
      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', 'Satisfied', 'btn_satisfied');

      expect(handled).toBe(true);
      expect(mockSession.collectedAnswers['step_1']).toBeDefined();
      expect(mockSession.collectedAnswers['step_1'].answer).toBe('btn_satisfied');

      // Lead update
      expect(mockLeadModel.findOne).toHaveBeenCalled();
      expect(mockLead.category).toBe('satisfied_customer');
      expect(mockLead.questionResponses).toHaveLength(1);
      expect(mockLead.save).toHaveBeenCalled();

      // Messages service dispatches step 2
      expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          templateName: 'survey_q2',
        }),
      );

      expect(mockSession.currentStepId).toBe('step_2');
      expect(mockSession.save).toHaveBeenCalled();
    });

    it('should support sequential auto-advance fallback when customer types free text instead of clicking buttons', async () => {
      // Simulate on step 1, customer replies free-text "I loved your prompt response!" (does not match button IDs)
      const handled = await service.handleFlowInboundReply(
        'ws_123',
        '+919876543210',
        'I loved your prompt response!',
      );

      expect(handled).toBe(true);
      expect(mockSession.collectedAnswers['step_1'].answer).toBe('I loved your prompt response!');
      // Sequential fallback advances to step_2
      expect(mockSession.currentStepId).toBe('step_2');
      expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          templateName: 'survey_q2',
        }),
      );
    });

    it('should complete flow session and update campaign counters when reaching terminal step', async () => {
      // Set session currently at step_3 (terminal step)
      mockSession.currentStepId = 'step_3';
      mockSession.stepHistory = [
        { stepId: 'step_3', templateName: 'survey_thankyou', sentAt: new Date() },
      ];

      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', 'Thank you!');

      expect(handled).toBe(true);
      expect(mockSession.status).toBe('completed');
      expect(mockSession.save).toHaveBeenCalled();

      // Increments counters
      expect(mockCampaignModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'camp_123',
        { $inc: { flowCompletedCount: 1, repliedCount: 1 } },
      );

      // Remaining sessions = 0 -> marks campaign completed
      expect(mockCampaignModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'camp_123',
        expect.objectContaining({
          status: 'completed',
        }),
      );

      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'campaign:status',
        expect.objectContaining({
          status: 'completed',
        }),
      );
    });

    it('should suppress generic AI auto-reply when campaign is paused or failed', async () => {
      mockCampaign.status = 'paused';

      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', 'Hello');

      expect(handled).toBe(true);
      expect(mockMessagesService.sendTemplateMessage).not.toHaveBeenCalled();
    });
  });

  describe('resolveFlowComponents', () => {
    it('should replace answers placeholder with previous collected answer', () => {
      const components = [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: '{{answers.step_1}}' },
          ],
        },
      ];

      const collectedAnswers = {
        step_1: {
          stepId: 'step_1',
          questionSnippet: 'Satisfaction',
          answer: 'Highly Satisfied',
          answeredAt: new Date(),
        },
      };

      const resolved = service.resolveFlowComponents(components, 'Rohit', collectedAnswers);
      expect(resolved[0].parameters[0].text).toBe('Highly Satisfied');
    });

    it('should fallback to contactName when no previous answer is available', () => {
      const components = [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: '{{answers.missing_step}}' },
          ],
        },
      ];

      const resolved = service.resolveFlowComponents(components, 'Aarav Sharma', {});
      expect(resolved[0].parameters[0].text).toBe('Aarav Sharma');
    });
    it('should construct body parameters from variableMappings when components is empty', () => {
      const variableMappings = {
        '1': '{{name}}',
        '2': '{{last_answer}}',
      };

      const collectedAnswers = {
        step_1: {
          stepId: 'step_1',
          questionSnippet: 'Plan Choice',
          answer: 'Enterprise Plan',
          answeredAt: new Date(),
        },
      };

      const resolved = service.resolveFlowComponents([], 'Alex Morgan', collectedAnswers, variableMappings);
      expect(resolved).toHaveLength(1);
      expect(resolved[0].type).toBe('body');
      expect(resolved[0].parameters).toHaveLength(2);
      expect(resolved[0].parameters[0].text).toBe('Alex Morgan');
      expect(resolved[0].parameters[1].text).toBe('Enterprise Plan');
    });

    it('should resolve specific step answer in variableMappings {{answers.<stepId>}}', () => {
      const variableMappings = {
        '1': '{{answers.step_welcome}}',
      };

      const collectedAnswers = {
        step_welcome: {
          stepId: 'step_welcome',
          questionSnippet: 'Welcome',
          answer: 'Ready To Scale',
          answeredAt: new Date(),
        },
      };

      const resolved = service.resolveFlowComponents([], 'Alex', collectedAnswers, variableMappings);
      expect(resolved[0].parameters[0].text).toBe('Ready To Scale');
    });
  });

  describe('handleCampaignInboundInterception', () => {
    it('should intercept and advance active flow session, returning true to suppress AI', async () => {
      mockSession.status = 'active';
      mockSessionModel.findOne.mockReturnValue({
        sort: jest.fn().mockResolvedValue(mockSession),
      });

      const intercepted = await service.handleCampaignInboundInterception(
        'ws_123',
        '+919876543210',
        'contact_123',
        'btn_satisfied',
        'btn_satisfied',
      );

      expect(intercepted).toBe(true);
      expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          templateName: 'survey_q2',
        }),
      );
    });

    it('should intercept recent completed flow session within 48h and suppress AI', async () => {
      // 1st call for active session returns null
      mockSessionModel.findOne
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue(null),
        })
        // 2nd call for recent completed/timed_out session returns completed session
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue({
            _id: 'session_comp_1',
            campaignId: 'camp_123',
            status: 'completed',
            updatedAt: new Date(),
          }),
        });

      const intercepted = await service.handleCampaignInboundInterception(
        'ws_123',
        '+919876543210',
        'contact_123',
        'Thank you so much!',
      );

      expect(intercepted).toBe(true);
      expect(mockLeadModel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
        }),
      );
    });

    it('should intercept recent broadcast campaign targeted to contact and suppress AI', async () => {
      // No active session
      mockSessionModel.findOne
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue(null),
        })
        // No completed session
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue(null),
        });

      // Contact lookup matches contact ID
      mockContactModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([{ _id: 'contact_broadcast_1' }]),
        }),
      });

      const mockBroadcastCampaign = {
        _id: 'camp_broadcast_999',
        name: 'VIP Festive Blast',
        workspaceId: 'ws_123',
        campaignMode: 'broadcast',
        status: 'completed',
        contactIds: ['contact_broadcast_1'],
        updatedAt: new Date(),
      };

      mockCampaignModel.findOne.mockReturnValue({
        sort: jest.fn().mockResolvedValue(mockBroadcastCampaign),
      });

      const intercepted = await service.handleCampaignInboundInterception(
        'ws_123',
        '+919876543210',
        'contact_broadcast_1',
        'I want to claim the discount!',
      );

      expect(intercepted).toBe(true);
      expect(mockCampaignModel.findByIdAndUpdate).toHaveBeenCalledWith(
        mockBroadcastCampaign._id,
        { $inc: { repliedCount: 1 } },
      );
      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'campaign:replied',
        expect.objectContaining({
          campaignId: 'camp_broadcast_999',
          response: 'I want to claim the discount!',
        }),
      );
    });

    it('should return false if recipient is not part of any active or recent campaign', async () => {
      mockSessionModel.findOne
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue(null),
        })
        .mockReturnValueOnce({
          sort: jest.fn().mockResolvedValue(null),
        });

      mockContactModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      });

      mockCampaignModel.findOne.mockReturnValue({
        sort: jest.fn().mockResolvedValue(null),
      });

      const intercepted = await service.handleCampaignInboundInterception(
        'ws_123',
        '+919999999999',
        undefined,
        'Random general message',
      );

      expect(intercepted).toBe(false);
    });
  });

  describe('External API Enrichment & Multi-App Webhook Transmission', () => {
    it('should execute step apiCall, resolve {{api.*}} & {{vars.*}} placeholders, and transmit campaign.flow_started to multiple targets', async () => {
      const apiBackedCampaign: any = {
        _id: 'camp_api_1',
        name: 'Order Status Follow-Up',
        workspaceId: 'ws_123',
        campaignMode: 'conversational_flow',
        flowId: 'flow_visual_1',
        languageCode: 'en_US',
        externalContext: { orderId: 'ORD-9001', storeName: 'Acme Store' },
        targetWebhookIds: ['wh_1'],
        externalWebhookUrls: ['https://erp.example.com/hook'],
        flow: {
          startStepId: 'step_order_check',
          sourceFlowId: 'flow_visual_1',
          steps: [
            {
              id: 'step_order_check',
              title: 'Order Update',
              templateName: 'order_status_template',
              variableMappings: {
                '1': '{{name}}',
                '2': '{{vars.orderId}}',
                '3': '{{api.orderStatus}}',
              },
              apiCall: {
                enabled: true,
                method: 'GET',
                url: 'https://shop.example.com/api/orders/{{vars.orderId}}',
                authType: 'bearer',
                authToken: 'secret-token',
                responseMappings: { orderStatus: 'orderStatus' },
              },
              transitions: [],
            },
          ],
        },
      };

      const session = await service.startFlowForRecipient(
        'ws_123',
        apiBackedCampaign,
        '+919876543210',
        'Rohit Sharma',
      );

      expect(session).toBeDefined();
      expect(mockFlowExecutionEngine.executeApiCallConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'https://shop.example.com/api/orders/{{vars.orderId}}',
        }),
        expect.objectContaining({
          vars: { orderId: 'ORD-9001', storeName: 'Acme Store' },
        }),
      );

      expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          templateName: 'order_status_template',
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: 'Rohit Sharma' },
                { type: 'text', text: 'ORD-9001' },
                { type: 'text', text: 'Shipped' },
              ],
            },
          ],
        }),
      );

      // Should emit flow.api_completed and campaign.flow_started to multi-app targets
      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'flow.api_completed',
        expect.objectContaining({
          campaignId: 'camp_api_1',
          flowId: 'flow_visual_1',
          statusCode: 200,
        }),
        expect.objectContaining({
          targetWebhookIds: ['wh_1'],
          externalWebhookUrls: ['https://erp.example.com/hook'],
          includeSubscribed: true,
        }),
      );

      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'campaign.flow_started',
        expect.objectContaining({
          campaignId: 'camp_api_1',
          flowId: 'flow_visual_1',
          contactPhone: '919876543210',
          externalContext: { orderId: 'ORD-9001', storeName: 'Acme Store' },
        }),
        expect.objectContaining({
          targetWebhookIds: ['wh_1'],
          externalWebhookUrls: ['https://erp.example.com/hook'],
          includeSubscribed: true,
        }),
      );
    });

    it('should emit campaign.flow_step and campaign.flow_completed with answers and externalContext', async () => {
      mockCampaign.targetWebhookIds = ['wh_crm'];
      mockCampaign.externalWebhookUrls = ['https://analytics.example.com/events'];
      mockSession.currentStepId = 'step_3';
      mockSession.externalContext = { orderId: 'ORD-555' };
      mockSession.apiContext = { orderStatus: 'Delivered' };
      mockSession.stepHistory = [
        { stepId: 'step_3', templateName: 'survey_thankyou', sentAt: new Date() },
      ];

      const handled = await service.handleFlowInboundReply('ws_123', '+919876543210', '5 stars!');

      expect(handled).toBe(true);
      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'campaign.flow_step',
        expect.objectContaining({
          campaignId: 'camp_123',
          stepId: 'step_3',
          answer: '5 stars!',
          externalContext: { orderId: 'ORD-555' },
        }),
        expect.objectContaining({
          targetWebhookIds: ['wh_crm'],
          externalWebhookUrls: ['https://analytics.example.com/events'],
        }),
      );

      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'campaign.flow_completed',
        expect.objectContaining({
          campaignId: 'camp_123',
          externalContext: { orderId: 'ORD-555' },
          apiContext: { orderStatus: 'Delivered' },
        }),
        expect.objectContaining({
          targetWebhookIds: ['wh_crm'],
          externalWebhookUrls: ['https://analytics.example.com/events'],
        }),
      );
    });

    it('should block loopback/private SSRF URLs in fallback executeStepApiCall', async () => {
      // Remove flowExecutionEngine temporarily to exercise built-in fallback
      (service as any).flowExecutionEngine = undefined;

      const result = await service.executeStepApiCall(
        'ws_123',
        mockCampaign,
        {
          enabled: true,
          method: 'GET',
          url: 'http://127.0.0.1:8080/internal-secret',
        },
        {
          contactPhone: '919876543210',
          collectedAnswers: {},
          externalContext: {},
          apiContext: {},
        },
      );

      expect(result.ok).toBe(false);
      expect(result.error).toContain('Blocked private/loopback host');
    });

    it('should integrate real CampaignFlowService + real FlowExecutionEngine end-to-end with responseMappings', async () => {
      const realEngine = new FlowExecutionEngine(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockSocketGateway,
        {} as any,
        mockMessagesService,
        mockDispatcher,
      );

      const wiredService = new CampaignFlowService(
        mockSessionModel,
        mockCampaignModel,
        mockLeadModel,
        mockContactModel,
        mockMessagesService,
        mockSocketGateway,
        undefined,
        mockDispatcher,
        realEngine,
      );

      const originalFetch = global.fetch;
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            order: {
              id: 'ORD-REAL-1',
              status: 'Out for Delivery',
              trackingCode: 'TRK-8899',
            },
          }),
      } as any);
      global.fetch = fetchMock as any;

      try {
        const realIntegrationCampaign: any = {
          _id: 'camp_real_int_1',
          name: 'Real Engine Order Lookup',
          workspaceId: 'ws_123',
          campaignMode: 'conversational_flow',
          flowId: 'flow_real_1',
          languageCode: 'en_US',
          externalContext: { orderId: 'ORD-REAL-1' },
          targetWebhookIds: ['wh_1'],
          flow: {
            startStepId: 'step_lookup',
            steps: [
              {
                id: 'step_lookup',
                title: 'Order Lookup',
                templateName: 'order_update_tpl',
                variableMappings: {
                  '1': '{{name}}',
                  '2': '{{api.orderStatus}}',
                  '3': '{{api.trackingCode}}',
                },
                apiCall: {
                  enabled: true,
                  method: 'GET',
                  url: 'https://api.shop.example.com/orders/{{vars.orderId}}',
                  authType: 'bearer',
                  authToken: 'live_shop_token',
                  responseMappings: {
                    orderStatus: 'order.status',
                    trackingCode: 'order.trackingCode',
                  },
                },
                transitions: [],
              },
            ],
          },
        };

        const session = await wiredService.startFlowForRecipient(
          'ws_123',
          realIntegrationCampaign,
          '+919876543210',
          'Priya Verma',
        );

        expect(session).toBeDefined();
        expect(fetchMock).toHaveBeenCalledWith(
          'https://api.shop.example.com/orders/ORD-REAL-1',
          expect.objectContaining({
            method: 'GET',
            redirect: 'manual',
            headers: expect.objectContaining({
              Authorization: 'Bearer live_shop_token',
            }),
          }),
        );
        expect(mockMessagesService.sendTemplateMessage).toHaveBeenCalledWith(
          'ws_123',
          expect.objectContaining({
            templateName: 'order_update_tpl',
            components: [
              {
                type: 'body',
                parameters: [
                  { type: 'text', text: 'Priya Verma' },
                  { type: 'text', text: 'Out for Delivery' },
                  { type: 'text', text: 'TRK-8899' },
                ],
              },
            ],
          }),
        );
        expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
          'ws_123',
          'flow.api_completed',
          expect.objectContaining({
            campaignId: 'camp_real_int_1',
            statusCode: 200,
            ok: true,
            mappedVariables: {
              orderStatus: 'Out for Delivery',
              trackingCode: 'TRK-8899',
            },
          }),
          expect.any(Object),
        );
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
