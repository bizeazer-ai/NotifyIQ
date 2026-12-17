import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test_secret',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
  },
}));

jest.mock('bullmq', () => {
  return {
    Worker: jest.fn().mockImplementation((name, processor) => ({
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(true),
      processor,
    })),
  };
});

import { CampaignWorker } from './campaign.worker.js';
import { QueueService } from '../queue.service.js';
import { RedisService } from '../../common/services/redis.service.js';
import { SocketGateway } from '../../socket/socket.gateway.js';
import { Workspace } from '../../database/schemas/workspace.schema.js';
import { Contact } from '../../database/schemas/contact.schema.js';
import { Conversation } from '../../database/schemas/conversation.schema.js';
import { Message } from '../../database/schemas/message.schema.js';
import { Campaign } from '../../database/schemas/campaign.schema.js';
import { CampaignFlowService } from '../../flows/campaign-flow.service.js';
import { WhatsappFlowsService } from '../../whatsapp-flows/whatsapp-flows.service.js';
import { encrypt } from '../../lib/utils/encryption.js';

describe('CampaignWorker', () => {
  let worker: CampaignWorker;
  let processor: Function;

  const mockCampaignFlowService = {
    startFlowForRecipient: jest.fn().mockResolvedValue({ _id: 'session_flow_123' }),
  };

  const mockWhatsappFlowsService = {
    dispatchFlow: jest.fn().mockResolvedValue({
      dispatch: { _id: 'disp_1', flowToken: 'niq_tok_123' },
      message: { waMessageId: 'wamid.mock_flow_123' },
    }),
    createDispatchToken: jest.fn().mockResolvedValue({
      _id: 'disp_tpl_1',
      flowToken: 'niq_tpl_tok_123',
    }),
  };

  const mockRedisClient = {
    eval: jest.fn().mockResolvedValue(1),
  };

  const mockRedisService = {
    getClient: jest.fn().mockReturnValue(mockRedisClient),
  };

  const mockQueueService = {
    createWorker: jest.fn().mockImplementation((name, processor) => ({
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(true),
      processor,
    })),
  };

  const mockSocketGateway = {
    emitToWorkspace: jest.fn(),
  };

  const mockWorkspace = {
    _id: 'ws_123',
    waba: {
      phoneNumberId: 'phone_123',
      accessToken: encrypt('EAABmocktoken'),
    },
  };

  const mockContact = {
    _id: 'contact_1',
    phone: '+919876543210',
    optedOut: false,
    deletionRequestedAt: null,
  };

  const mockWorkspaceModel = {
    findById: jest.fn().mockResolvedValue(mockWorkspace),
  };

  const mockContactModel = {
    findById: jest.fn().mockResolvedValue(mockContact),
  };

  const mockConversationModel = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({ _id: 'conv_123' }),
  };

  const mockMessageModel = {
    create: jest.fn().mockResolvedValue({ _id: 'msg_123', status: 'sent' }),
  };

  const mockCampaignModel = {
    findById: jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    }),
    findByIdAndUpdate: jest.fn().mockResolvedValue({}),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.MOCK_SERVICES = 'true';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CampaignWorker,
        { provide: QueueService, useValue: mockQueueService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: getModelToken(Campaign.name), useValue: mockCampaignModel },
        { provide: CampaignFlowService, useValue: mockCampaignFlowService },
        { provide: WhatsappFlowsService, useValue: mockWhatsappFlowsService },
      ],
    }).compile();

    worker = module.get<CampaignWorker>(CampaignWorker);
    worker.onModuleInit();
    processor = (worker as any).worker.processor;
  });

  describe('Campaign Job Execution', () => {
    it('should process campaign dispatches and enforce opt-out checks', async () => {
      const jobData = {
        data: {
          campaignId: 'camp_101',
          workspaceId: 'ws_123',
          templateName: 'summer_promo',
          contactIds: ['contact_1'],
          languageCode: 'en',
        },
      };

      const result = await processor(jobData);

      expect(mockWorkspaceModel.findById).toHaveBeenCalledWith('ws_123');
      expect(mockContactModel.findById).toHaveBeenCalledWith('contact_1');
      expect(mockMessageModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
          direction: 'outbound',
          type: 'template',
        }),
      );
      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith('ws_123', 'message.sent', expect.any(Object));
      expect(result).toEqual({
        campaignId: 'camp_101',
        successCount: 1,
        skipCount: 0,
      });
    });

    it('should skip opted-out contacts for DPDP compliance', async () => {
      mockContactModel.findById.mockResolvedValueOnce({ ...mockContact, optedOut: true });

      const jobData = {
        data: {
          campaignId: 'camp_102',
          workspaceId: 'ws_123',
          templateName: 'summer_promo',
          contactIds: ['contact_opted_out'],
          languageCode: 'en',
        },
      };

      const result = await processor(jobData);

      expect(result.successCount).toBe(0);
      expect(result.skipCount).toBe(1);
    });

    it('should dispatch via CampaignFlowService when campaignMode is conversational_flow', async () => {
      const jobData = {
        data: {
          campaignId: 'camp_flow_103',
          workspaceId: 'ws_123',
          campaignMode: 'conversational_flow',
          contactIds: ['contact_1'],
          flow: {
            startStepId: 'step_1',
            steps: [{ id: 'step_1', title: 'Survey', templateName: 'survey_tmpl' }],
          },
        },
      };

      const result = await processor(jobData);

      expect(mockCampaignFlowService.startFlowForRecipient).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          campaignMode: 'conversational_flow',
        }),
        '+919876543210',
        undefined,
      );

      expect(result).toEqual({
        successCount: 1,
        skipCount: 0,
        mode: 'conversational_flow',
      });
    });

    it('should forward externalContext and per-recipient variables when starting flowId campaign', async () => {
      const jobData = {
        data: {
          campaignId: 'camp_flow_104',
          workspaceId: 'ws_123',
          campaignMode: 'conversational_flow',
          flowId: 'flow_visual_99',
          contactIds: ['contact_1'],
          externalContext: { storeName: 'Acme Shop' },
          recipientVariables: {
            contact_1: { orderId: 'ORD-4242' },
          },
          targetWebhookIds: ['wh_1', 'wh_2'],
          flow: {
            startStepId: 'step_1',
            steps: [{ id: 'step_1', title: 'Order Check', templateName: 'order_tmpl' }],
          },
        },
      };

      const result = await processor(jobData);

      expect(mockCampaignFlowService.startFlowForRecipient).toHaveBeenCalledWith(
        'ws_123',
        expect.objectContaining({
          campaignMode: 'conversational_flow',
          flowId: 'flow_visual_99',
          targetWebhookIds: ['wh_1', 'wh_2'],
        }),
        '+919876543210',
        undefined,
        { storeName: 'Acme Shop', orderId: 'ORD-4242' },
      );

      expect(result).toEqual({
        successCount: 1,
        skipCount: 0,
        mode: 'conversational_flow',
      });
    });

    it('should interpolate {{vars.*}} in broadcast templateParameters.bodyParams', async () => {
      const jobData = {
        data: {
          campaignId: 'camp_broadcast_105',
          workspaceId: 'ws_123',
          templateName: 'order_shipped',
          contactIds: ['contact_1'],
          languageCode: 'en_US',
          externalContext: { carrier: 'BlueDart' },
          recipientVariables: {
            contact_1: { trackingId: 'BD-9988' },
          },
          templateParameters: {
            bodyParams: ['{{name}}', '{{vars.carrier}}', '{{vars.trackingId}}'],
          },
        },
      };

      const result = await processor(jobData);

      expect(result.successCount).toBe(1);
      expect(mockMessageModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
          type: 'template',
          status: 'sent',
        }),
      );
    });

    it('should dispatch WhatsApp Flow Form per recipient with merged initialData and multi-app webhook targets when campaignMode is whatsapp_flow', async () => {
      const campaignObjectId = '65f1a2b3c4d5e6f7a8b9c0d1';
      mockContactModel.findById
        .mockResolvedValueOnce(mockContact)
        .mockResolvedValueOnce({ ...mockContact, _id: 'contact_opted_out', optedOut: true });

      const jobData = {
        data: {
          campaignId: campaignObjectId,
          workspaceId: 'ws_123',
          campaignMode: 'whatsapp_flow',
          whatsappFlowId: 'wf_form_1',
          whatsappFlowDispatchType: 'interactive',
          whatsappFlowConfig: {
            ctaText: 'Track Order',
            headerText: 'Order Status',
            bodyText: 'Check your order status below.',
            initialScreen: 'ORDER_LOOKUP',
            initialData: { storeName: 'Acme Store' },
          },
          contactIds: ['contact_1', 'contact_opted_out'],
          externalContext: { source: 'shopify' },
          recipientVariables: {
            contact_1: { orderId: 'ORD-555' },
          },
          targetWebhookIds: ['wh_crm', 'wh_erp'],
          externalWebhookUrls: ['https://analytics.example.com/hook'],
          webhookTargets: [{ name: 'ERP', url: 'https://erp.example.com/hook' }],
        },
      };

      const result = await processor(jobData);

      expect(mockWhatsappFlowsService.dispatchFlow).toHaveBeenCalledTimes(1);
      expect(mockWhatsappFlowsService.dispatchFlow).toHaveBeenCalledWith(
        'ws_123',
        'wf_form_1',
        expect.objectContaining({
          to: '+919876543210',
          dispatchType: 'interactive',
          ctaText: 'Track Order',
          headerText: 'Order Status',
          bodyText: 'Check your order status below.',
          initialScreen: 'ORDER_LOOKUP',
          initialData: {
            storeName: 'Acme Store',
            source: 'shopify',
            orderId: 'ORD-555',
          },
          campaignId: campaignObjectId,
          externalContext: {
            source: 'shopify',
            orderId: 'ORD-555',
          },
          targetWebhookIds: ['wh_crm', 'wh_erp'],
          externalWebhookUrls: ['https://analytics.example.com/hook'],
          webhookTargets: [{ name: 'ERP', url: 'https://erp.example.com/hook' }],
        }),
      );
      expect(mockCampaignModel.findByIdAndUpdate).toHaveBeenCalledWith(
        campaignObjectId,
        expect.objectContaining({
          status: 'completed',
          sentCount: 1,
          failedCount: 1,
        }),
      );
      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'campaign:status',
        expect.objectContaining({
          campaignId: campaignObjectId,
          status: 'completed',
          sentCount: 1,
          failedCount: 1,
        }),
      );
      expect(result).toEqual({
        campaignId: campaignObjectId,
        successCount: 1,
        skipCount: 1,
        mode: 'whatsapp_flow',
      });
    });

    it('should forward multi-app webhook targets to createDispatchToken for FLOW-button broadcast templates', async () => {
      process.env.MOCK_SERVICES = 'false';
      mockWorkspaceModel.findById.mockResolvedValueOnce({
        _id: 'ws_123',
        waba: {
          phoneNumberId: 'phone_123',
          businessAccountId: 'waba_123',
          accessToken: encrypt('EAABliveToken'),
        },
      });

      const originalFetch = global.fetch;
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            data: [
              {
                name: 'flow_cta_template',
                language: 'en_US',
                components: [
                  { type: 'BODY', text: 'Complete your order survey' },
                  { type: 'BUTTONS', buttons: [{ type: 'FLOW', flow_id: 'meta_flow_99' }] },
                ],
              },
            ],
          }),
        } as any)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ messages: [{ id: 'wamid.live_flow_tpl_1' }] }),
        } as any);

      try {
        const result = await processor({
          data: {
            campaignId: 'camp_flow_tpl_1',
            workspaceId: 'ws_123',
            templateName: 'flow_cta_template',
            contactIds: ['contact_1'],
            languageCode: 'en_US',
            externalContext: { source: 'erp' },
            recipientVariables: { contact_1: { orderId: 'ORD-77' } },
            targetWebhookIds: ['wh_crm'],
            externalWebhookUrls: ['https://erp.example.com/events'],
          },
        });

        expect(mockWhatsappFlowsService.createDispatchToken).toHaveBeenCalledWith(
          expect.objectContaining({
            workspaceId: 'ws_123',
            metaFlowId: 'meta_flow_99',
            campaignId: 'camp_flow_tpl_1',
            dispatchType: 'template',
            externalContext: { source: 'erp', orderId: 'ORD-77' },
            targetWebhookIds: ['wh_crm'],
            externalWebhookUrls: ['https://erp.example.com/events'],
          }),
        );
        expect(result.successCount).toBe(1);
      } finally {
        global.fetch = originalFetch;
        process.env.MOCK_SERVICES = 'true';
      }
    });

    it('should skip contacts belonging to a different workspace', async () => {
      mockContactModel.findById.mockResolvedValueOnce({
        ...mockContact,
        _id: 'contact_other_ws',
        workspaceId: 'ws_other',
      });

      const result = await processor({
        data: {
          campaignId: 'camp_cross_tenant',
          workspaceId: 'ws_123',
          templateName: 'hello_world',
          contactIds: ['contact_other_ws'],
        },
      });

      expect(result.successCount).toBe(0);
      expect(result.skipCount).toBe(1);
    });
  });
});
