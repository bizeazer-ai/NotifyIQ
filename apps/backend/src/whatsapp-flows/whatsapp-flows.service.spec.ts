import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import crypto from 'crypto';

jest.mock('@notifyiq/config', () => ({
  env: {
    ENCRYPTION_KEY: '12345678901234567890123456789012',
    CLIENT_URL: 'https://console.notifyiq.app',
    META_ACCESS_TOKEN: 'mock_meta_token',
  },
}));

import { WhatsappFlowsService } from './whatsapp-flows.service.js';
import { WhatsappFlow } from '../database/schemas/whatsapp-flow.schema.js';
import {
  WhatsappFlowDispatch,
  WhatsappFlowSubmission,
} from '../database/schemas/whatsapp-flow-submission.schema.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { Contact } from '../database/schemas/contact.schema.js';
import { ExtractedLead } from '../database/schemas/extracted-lead.schema.js';
import { AuditLog } from '../database/schemas/audit-log.schema.js';
import { MetaApiLog } from '../database/schemas/meta-api-log.schema.js';
import { MessagesService } from '../messages/messages.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { OutboundWebhookDispatcher } from '../outbound-webhooks/outbound-webhook.dispatcher.js';
import { encrypt } from '../lib/utils/encryption.js';
import { generateRsaKeyPairPem } from './flow-crypto.js';

describe('WhatsappFlowsService', () => {
  let service: WhatsappFlowsService;

  const mockWorkspace: any = {
    _id: 'ws_123',
    name: 'Test Workspace',
    waba: {
      businessAccountId: 'waba_999',
      phoneNumberId: 'phone_888',
      accessToken: encrypt('EAAB_live_token'),
      flowPublicKey: null,
      flowPrivateKey: null,
      flowPublicKeyUploadedAt: null,
    },
    save: jest.fn().mockResolvedValue(true),
    markModified: jest.fn(),
  };

  const mockFlowModel: any = {
    create: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    findOneAndUpdate: jest.fn(),
    deleteOne: jest.fn(),
  };

  const mockDispatchModel: any = {
    create: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
  };

  const mockSubmissionModel: any = {
    create: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    aggregate: jest.fn().mockResolvedValue([]),
  };

  const mockWorkspaceModel: any = {
    findById: jest.fn(),
  };

  const mockContactModel: any = {
    findOne: jest.fn(),
  };

  const mockLeadModel: any = {
    findOneAndUpdate: jest.fn().mockResolvedValue({}),
  };

  const mockAuditLogModel: any = {
    create: jest.fn().mockResolvedValue({}),
  };

  const mockMetaApiLogModel: any = {
    create: jest.fn().mockResolvedValue({}),
  };

  const mockMessagesService: any = {
    sendInteractiveFlowMessage: jest.fn().mockResolvedValue({ waMessageId: 'wamid_int_1' }),
    sendTemplateMessage: jest.fn().mockResolvedValue({ waMessageId: 'wamid_tpl_1' }),
    sendTextMessage: jest.fn().mockResolvedValue({ waMessageId: 'wamid_txt_1' }),
  };

  const mockSocketGateway: any = {
    emitToWorkspace: jest.fn(),
  };

  const mockDispatcher: any = {
    dispatchEvent: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.MOCK_SERVICES = 'false';
    process.env.META_API_VERSION = 'v20.0';
    mockWorkspaceModel.findById.mockResolvedValue(mockWorkspace);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsappFlowsService,
        { provide: getModelToken(WhatsappFlow.name), useValue: mockFlowModel },
        { provide: getModelToken(WhatsappFlowDispatch.name), useValue: mockDispatchModel },
        { provide: getModelToken(WhatsappFlowSubmission.name), useValue: mockSubmissionModel },
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(ExtractedLead.name), useValue: mockLeadModel },
        { provide: getModelToken(AuditLog.name), useValue: mockAuditLogModel },
        { provide: getModelToken(MetaApiLog.name), useValue: mockMetaApiLogModel },
        { provide: MessagesService, useValue: mockMessagesService },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: OutboundWebhookDispatcher, useValue: mockDispatcher },
      ],
    }).compile();

    service = module.get<WhatsappFlowsService>(WhatsappFlowsService);
  });

  describe('Flow Graph API Creation, Assets & Publish', () => {
    it('should create a flow container on Graph API and upload flow.json assets', async () => {
      const originalFetch = global.fetch;
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ id: 'meta_flow_777' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, validation_errors: [] }),
        });
      global.fetch = mockFetch as any;

      const createdFlow: any = {
        _id: 'flow_doc_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_flow_777',
        name: 'Lead Capture Flow',
        status: 'DRAFT',
        flowJson: {},
        isDynamic: false,
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockFlowModel.create.mockResolvedValueOnce(createdFlow);
      mockFlowModel.findOne.mockResolvedValueOnce(createdFlow);

      try {
        const res = await service.createFlow('ws_123', {
          name: 'Lead Capture Flow',
          categories: ['LEAD_GENERATION'],
          flowJson: { version: '6.0', screens: [{ id: 'WELCOME_SCREEN', title: 'Welcome' }] },
        });

        expect(res.metaFlowId).toBe('meta_flow_777');
        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'https://graph.facebook.com/v20.0/waba_999/flows',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ name: 'Lead Capture Flow', categories: ['LEAD_GENERATION'] }),
          }),
        );
        expect(mockFetch).toHaveBeenNthCalledWith(
          2,
          'https://graph.facebook.com/v20.0/meta_flow_777/assets',
          expect.objectContaining({ method: 'POST' }),
        );
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('should reject asset upload on PUBLISHED immutable flow', async () => {
      mockFlowModel.findOne.mockResolvedValueOnce({
        _id: 'flow_doc_1',
        workspaceId: 'ws_123',
        status: 'PUBLISHED',
      });

      await expect(
        service.uploadFlowAssets('ws_123', 'flow_doc_1', {
          flowJson: { version: '6.0', screens: [] },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should publish flow via POST /{FLOW_ID}/publish', async () => {
      const originalFetch = global.fetch;
      const mockFetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });
      global.fetch = mockFetch as any;

      const draftFlow: any = {
        _id: 'flow_doc_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_flow_777',
        name: 'Lead Capture Flow',
        status: 'DRAFT',
        isDynamic: false,
        save: jest.fn().mockResolvedValue(true),
      };
      mockFlowModel.findOne.mockResolvedValueOnce(draftFlow);

      try {
        const res = await service.publishFlow('ws_123', 'flow_doc_1');
        expect(res.status).toBe('PUBLISHED');
        expect(mockFetch).toHaveBeenCalledWith(
          'https://graph.facebook.com/v20.0/meta_flow_777/publish',
          expect.objectContaining({ method: 'POST' }),
        );
      } finally {
        global.fetch = originalFetch;
      }
    });
  });

  describe('Dynamic Flow Encryption & Data Exchange', () => {
    it('should generate RSA-2048 keys, upload public key, and roundtrip encrypted ping & data_exchange', async () => {
      const { publicKey, privateKey } = generateRsaKeyPairPem();
      mockWorkspace.waba.flowPublicKey = publicKey;
      mockWorkspace.waba.flowPrivateKey = encrypt(privateKey);

      const flowDoc: any = {
        _id: 'dyn_flow_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_dyn_1',
        isDynamic: true,
        flowJson: { screens: [{ id: 'BOOKING_SCREEN' }] },
        dynamicConfig: {
          screenData: {
            SLOT_SCREEN: { available_slots: ['10:00 AM', '02:00 PM'] },
          },
          nextScreenMap: {
            BOOKING_SCREEN: 'SLOT_SCREEN',
          },
        },
      };
      mockDispatchModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({ whatsappFlowId: 'dyn_flow_1' }),
      });
      mockFlowModel.findOne.mockResolvedValue(flowDoc);

      // Simulate Meta encrypting an incoming data_exchange request with workspace's public key
      const aesKey = crypto.randomBytes(16);
      const iv = crypto.randomBytes(16);
      const encryptedAesKey = crypto
        .publicEncrypt(
          {
            key: publicKey,
            padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha256',
          },
          aesKey,
        )
        .toString('base64');

      const requestPayload = {
        version: '3.0',
        action: 'data_exchange',
        screen: 'BOOKING_SCREEN',
        flow_token: 'niq_test_tok_1',
        data: { date: '2026-12-10' },
      };
      const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
      const encryptedFlowData = Buffer.concat([
        cipher.update(JSON.stringify(requestPayload), 'utf8'),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString('base64');

      const encryptedResponseBase64 = await service.handleDynamicDataExchange('ws_123', {
        encrypted_aes_key: encryptedAesKey,
        encrypted_flow_data: encryptedFlowData,
        initial_vector: iv.toString('base64'),
      });

      // Decrypt server response using flipped IV just as Meta clients do
      const respBuf = Buffer.from(encryptedResponseBase64, 'base64');
      const flippedIv = Buffer.from(iv.map((b) => ~b & 0xff));
      const decipher = crypto.createDecipheriv('aes-128-gcm', aesKey, flippedIv);
      decipher.setAuthTag(respBuf.subarray(-16));
      const plainJson = JSON.parse(
        Buffer.concat([decipher.update(respBuf.subarray(0, -16)), decipher.final()]).toString('utf8'),
      );

      expect(plainJson.screen).toBe('SLOT_SCREEN');
      expect(plainJson.data.available_slots).toEqual(['10:00 AM', '02:00 PM']);
      expect(plainJson.data.date).toBe('2026-12-10');
    });
  });

  describe('Dispatch & nfm_reply Inbound Recording', () => {
    it('should parse nfm_reply, correlate flow_token, update ExtractedLead CRM, and emit webhook', async () => {
      const dispatchDoc: any = {
        _id: 'disp_1',
        workspaceId: 'ws_123',
        flowToken: 'niq_tenant123_form45',
        whatsappFlowId: 'flow_doc_1',
        metaFlowId: 'meta_flow_777',
        campaignId: 'camp_55',
        status: 'sent',
        save: jest.fn().mockResolvedValue(true),
      };
      mockDispatchModel.findOne.mockResolvedValueOnce(dispatchDoc);
      mockFlowModel.findOne.mockResolvedValueOnce({
        _id: 'flow_doc_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_flow_777',
        name: 'Lead Capture Flow',
        followUpConfig: {
          confirmationMessage: 'Thanks {{full_name}}, we received your inquiry!',
          leadStatusOnSubmit: 'qualified',
          tagsToAdd: ['flow_lead'],
        },
      });
      mockSubmissionModel.findOne.mockResolvedValueOnce(null);
      mockSubmissionModel.create.mockResolvedValueOnce({
        _id: 'sub_1',
        submittedAt: new Date(),
      });

      const mockContact: any = {
        _id: 'contact_1',
        phone: '+919876543210',
        name: 'WhatsApp User',
        tags: [],
        save: jest.fn().mockResolvedValue(true),
      };

      const res = await service.handleNfmReplySubmission({
        workspaceId: 'ws_123',
        contact: mockContact,
        conversationId: 'conv_1',
        waMessageId: 'wamid.nfm_123',
        rawResponseJson: JSON.stringify({
          flow_token: 'niq_tenant123_form45',
          full_name: 'Aarav Sharma',
          email: 'aarav@example.com',
        }),
      });

      expect(res.handled).toBe(true);
      expect(res.suppressAiAutoReply).toBe(true);
      expect(res.parsedResponses).toEqual({
        full_name: 'Aarav Sharma',
        email: 'aarav@example.com',
      });
      expect(mockContact.name).toBe('Aarav Sharma');
      expect(mockContact.tags).toContain('flow_lead');
      expect(mockLeadModel.findOneAndUpdate).toHaveBeenCalled();
      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'whatsapp_flow.submitted',
        expect.objectContaining({
          flowToken: 'niq_tenant123_form45',
          responses: { full_name: 'Aarav Sharma', email: 'aarav@example.com' },
        }),
      );
      expect(mockMessagesService.sendTextMessage).toHaveBeenCalledWith('ws_123', {
        to: '+919876543210',
        body: 'Thanks Aarav Sharma, we received your inquiry!',
      });
    });

    it('should dispatch single & batch flows with initialData, externalContext, webhookTargets and emit whatsapp_flow.dispatched', async () => {
      mockFlowModel.findOne.mockResolvedValue({
        _id: 'flow_order_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_order_1',
        name: 'Order Status Form',
        status: 'PUBLISHED',
        isDynamic: true,
        flowJson: { screens: [{ id: 'ORDER_LOOKUP' }] },
        followUpConfig: {
          targetWebhookIds: ['wh_crm'],
          webhookTargets: [{ id: 'wh_crm', name: 'Salesforce CRM', events: ['whatsapp_flow.submitted'] }],
        },
      });
      mockContactModel.findOne.mockResolvedValue({ _id: 'c_1', phone: '+919876543210', name: 'Riya' });
      mockDispatchModel.create.mockImplementation(async (doc: any) => ({
        ...doc,
        _id: `disp_${Math.random().toString(36).slice(2, 7)}`,
        save: jest.fn().mockResolvedValue(true),
      }));
      mockDispatcher.dispatchEvent.mockResolvedValue({
        event: 'whatsapp_flow.dispatched',
        deliveredCount: 1,
        failedCount: 0,
        deliveries: [{ url: 'https://erp.example.com/hook', status: 'success', statusCode: 200 }],
      });

      const batchRes = await service.dispatchFlowBatch('ws_123', 'flow_order_1', {
        recipients: [
          { phone: '+919876543210', name: 'Riya', initialData: { order_id: 'ORD-101' } },
          { phone: '+919811122233', name: 'Kabir', initialData: { order_id: 'ORD-102' } },
        ],
        externalContext: { storeId: 'store_in_1' },
        targetWebhookIds: ['wh_orders'],
        externalWebhookUrls: ['https://erp.example.com/hook'],
        webhookTargets: [{ name: 'ERP Bridge', url: 'https://erp.example.com/hook' }],
      });

      expect(batchRes.total).toBe(2);
      expect(batchRes.sentCount).toBe(2);
      expect(batchRes.failedCount).toBe(0);
      expect(batchRes.results[0].ok).toBe(true);
      expect(batchRes.results[0].flowToken).toMatch(/^niq_/);
      expect(mockDispatchModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          initialData: { order_id: 'ORD-101' },
          externalContext: expect.objectContaining({ storeId: 'store_in_1', recipientName: 'Riya' }),
          targetWebhookIds: ['wh_orders'],
          externalWebhookUrls: ['https://erp.example.com/hook'],
          batchId: batchRes.batchId,
        }),
      );
      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'whatsapp_flow.dispatched',
        expect.objectContaining({
          flowName: 'Order Status Form',
          externalContext: expect.objectContaining({ storeId: 'store_in_1' }),
        }),
        expect.objectContaining({
          targetWebhookIds: expect.arrayContaining(['wh_crm', 'wh_orders']),
          externalWebhookUrls: ['https://erp.example.com/hook'],
          includeSubscribed: true,
        }),
      );
    });

    it('should fan out nfm_reply to merged multi-app webhook targets and record webhookDeliveries on submission', async () => {
      const dispatchDoc: any = {
        _id: 'disp_multi_1',
        workspaceId: 'ws_123',
        flowToken: 'niq_multi_tok',
        whatsappFlowId: 'flow_doc_multi',
        metaFlowId: 'meta_multi_1',
        campaignId: 'camp_multi_99',
        initialData: { order_id: 'ORD-555' },
        externalContext: { tenant: 'shopify_us' },
        targetWebhookIds: ['wh_shopify'],
        externalWebhookUrls: ['https://wms.example.com/events'],
        webhookTargets: [
          { name: 'WMS App', url: 'https://wms.example.com/events', events: ['whatsapp_flow.submitted'] },
          { name: 'Dispatch-Only App', url: 'https://dispatch-only.example.com/hook', events: ['whatsapp_flow.dispatched'] },
        ],
        status: 'sent',
        save: jest.fn().mockResolvedValue(true),
      };
      mockDispatchModel.findOne.mockResolvedValueOnce(dispatchDoc);
      mockFlowModel.findOne.mockResolvedValueOnce({
        _id: 'flow_doc_multi',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_multi_1',
        name: 'Product Order Form',
        followUpConfig: {
          leadStatusOnSubmit: 'qualified',
          targetWebhookIds: ['wh_crm_global'],
          externalWebhookUrls: ['https://analytics.example.com/ingest'],
          webhookTargets: [{ id: 'wh_crm_global', name: 'HubSpot CRM' }],
        },
      });
      mockSubmissionModel.findOne.mockResolvedValueOnce(null);

      const createdSubmission: any = {
        _id: 'sub_multi_1',
        submittedAt: new Date(),
        webhookDeliveries: [],
        save: jest.fn().mockResolvedValue(true),
      };
      mockSubmissionModel.create.mockResolvedValueOnce(createdSubmission);
      mockDispatcher.dispatchEvent.mockResolvedValueOnce({
        event: 'whatsapp_flow.submitted',
        deliveredCount: 2,
        failedCount: 1,
        deliveries: [
          { webhookId: 'wh_crm_global', url: 'https://hubspot.example.com/hook', status: 'success', statusCode: 200, durationMs: 42 },
          { webhookId: 'wh_shopify', url: 'https://shopify.example.com/hook', status: 'success', statusCode: 201, durationMs: 55 },
          { url: 'https://wms.example.com/events', status: 'failed', statusCode: 503, error: 'HTTP 503', durationMs: 91 },
        ],
      });

      const mockContact: any = {
        _id: 'contact_9',
        phone: '+919900112233',
        name: 'Meera',
        tags: [],
        save: jest.fn().mockResolvedValue(true),
      };

      const res = await service.handleNfmReplySubmission({
        workspaceId: 'ws_123',
        contact: mockContact,
        conversationId: 'conv_9',
        waMessageId: 'wamid.multi_1',
        rawResponseJson: JSON.stringify({
          flow_token: 'niq_multi_tok',
          selected_sku: 'SKU-PRO-1',
          quantity: 2,
        }),
      });

      expect(res.campaignId).toBe('camp_multi_99');
      expect(res.webhookDeliveries).toHaveLength(3);
      expect(res.webhookDeliveries?.[0]).toMatchObject({
        event: 'whatsapp_flow.submitted',
        name: 'HubSpot CRM',
        status: 'success',
        statusCode: 200,
      });
      expect(res.webhookDeliveries?.[2]).toMatchObject({
        name: 'WMS App',
        status: 'failed',
        statusCode: 503,
      });
      expect(createdSubmission.save).toHaveBeenCalled();

      // Verify dispatch-only target was filtered out while CRM + Shopify + Analytics + WMS were included
      expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
        'ws_123',
        'whatsapp_flow.submitted',
        expect.objectContaining({
          campaignId: 'camp_multi_99',
          initialData: { order_id: 'ORD-555' },
          externalContext: { tenant: 'shopify_us' },
          responses: { selected_sku: 'SKU-PRO-1', quantity: 2 },
        }),
        expect.objectContaining({
          targetWebhookIds: expect.arrayContaining(['wh_crm_global', 'wh_shopify']),
          externalWebhookUrls: expect.arrayContaining([
            'https://analytics.example.com/ingest',
            'https://wms.example.com/events',
          ]),
          includeSubscribed: true,
        }),
      );
      const sentOpts = mockDispatcher.dispatchEvent.mock.calls[0][3];
      expect(sentOpts.externalWebhookUrls).not.toContain('https://dispatch-only.example.com/hook');
    });
  });

  describe('2-Step Login Auth, Order/Product External Ops, SSRF & Config Updates', () => {
    it('should execute 2-step login_token auth -> product listing array mapping -> encrypted data_exchange roundtrip', async () => {
      const originalFetch = global.fetch;
      const { publicKey, privateKey } = generateRsaKeyPairPem();
      mockWorkspace.waba.flowPublicKey = publicKey;
      mockWorkspace.waba.flowPrivateKey = encrypt(privateKey);

      const mockFetch = jest
        .fn()
        // Step 1: Login URL
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ data: { access_token: 'ext_jwt_999' } }),
        })
        // Step 2: Product Listing URL
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              catalog: {
                items: [
                  { sku: 'SKU-1', name: 'Wireless Earbuds', price_label: '$49' },
                  { sku: 'SKU-2', name: 'Smart Watch', price_label: '$129' },
                ],
              },
            }),
        });
      global.fetch = mockFetch as any;

      const flowDoc: any = {
        _id: 'dyn_prod_flow',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_prod_1',
        isDynamic: true,
        flowJson: { screens: [{ id: 'PRODUCT_SCREEN' }, { id: 'ORDER_CONFIRM' }] },
        dynamicConfig: {
          authConfig: {
            authType: 'login_token',
            loginUrl: 'https://api.shop.example.com/oauth/token',
            loginMethod: 'POST',
            loginBody: { client_id: '{{context.clientId}}', secret: 's3cr3t' },
            loginTokenPath: 'data.access_token',
            loginHeaderName: 'Authorization',
            loginTokenPrefix: 'Bearer',
          },
          operations: {
            INIT: {
              method: 'GET',
              url: 'https://api.shop.example.com/products?category={{data.category}}',
              responseMapping: {
                product_options: 'catalog.items[].{id:sku,title:name,description:price_label}',
              },
              nextScreen: 'PRODUCT_SCREEN',
            },
          },
        },
      };

      mockDispatchModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          whatsappFlowId: 'dyn_prod_flow',
          contactPhone: '+919876543210',
          initialData: { category: 'electronics' },
          externalContext: { clientId: 'notifyiq_app' },
        }),
      });
      mockContactModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: 'c_1', phone: '+919876543210', name: 'Aarav' }),
      });
      mockFlowModel.findOne.mockResolvedValue(flowDoc);

      const aesKey = crypto.randomBytes(16);
      const iv = crypto.randomBytes(16);
      const encryptedAesKey = crypto
        .publicEncrypt(
          { key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
          aesKey,
        )
        .toString('base64');

      const requestPayload = {
        version: '3.0',
        action: 'INIT',
        flow_token: 'niq_prod_tok_1',
      };
      const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
      const encryptedFlowData = Buffer.concat([
        cipher.update(JSON.stringify(requestPayload), 'utf8'),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString('base64');

      try {
        const encryptedResponseBase64 = await service.handleDynamicDataExchange('ws_123', {
          encrypted_aes_key: encryptedAesKey,
          encrypted_flow_data: encryptedFlowData,
          initial_vector: iv.toString('base64'),
        });

        const respBuf = Buffer.from(encryptedResponseBase64, 'base64');
        const flippedIv = Buffer.from(iv.map((b) => ~b & 0xff));
        const decipher = crypto.createDecipheriv('aes-128-gcm', aesKey, flippedIv);
        decipher.setAuthTag(respBuf.subarray(-16));
        const plainJson = JSON.parse(
          Buffer.concat([decipher.update(respBuf.subarray(0, -16)), decipher.final()]).toString('utf8'),
        );

        expect(plainJson.screen).toBe('PRODUCT_SCREEN');
        expect(plainJson.data.product_options).toEqual([
          { id: 'SKU-1', title: 'Wireless Earbuds', description: '$49' },
          { id: 'SKU-2', title: 'Smart Watch', description: '$129' },
        ]);
        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'https://api.shop.example.com/oauth/token',
          expect.objectContaining({
            method: 'POST',
            redirect: 'manual',
            body: JSON.stringify({ client_id: 'notifyiq_app', secret: 's3cr3t' }),
          }),
        );
        expect(mockFetch).toHaveBeenNthCalledWith(
          2,
          'https://api.shop.example.com/products?category=electronics',
          expect.objectContaining({
            method: 'GET',
            redirect: 'manual',
            headers: expect.objectContaining({ Authorization: 'Bearer ext_jwt_999' }),
          }),
        );
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('should live-test order details operation with extractedPaths and handle 4xx/SSRF safely without throwing 500', async () => {
      const originalFetch = global.fetch;
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              order: { id: 'ORD-888', status: 'out_for_delivery', eta: 'Today 5 PM' },
            }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          text: async () => JSON.stringify({ message: 'Order not found' }),
        });
      global.fetch = mockFetch as any;

      try {
        const okRes = await service.testOperation('ws_123', {
          method: 'GET',
          url: 'https://orders.example.com/v1/orders/{{data.order_id}}',
          authType: 'api_key',
          apiKeyHeader: 'X-Store-Key',
          apiKeyValue: 'key_live_123',
          responseMapping: {
            order_status: 'order.status',
            delivery_eta: 'order.eta',
          },
          sampleData: { order_id: 'ORD-888' },
        });

        expect(okRes.ok).toBe(true);
        expect(okRes.statusCode).toBe(200);
        expect(okRes.url).toBe('https://orders.example.com/v1/orders/ORD-888');
        expect(okRes.mappedScreenData).toEqual({
          order_status: 'out_for_delivery',
          delivery_eta: 'Today 5 PM',
        });
        expect(okRes.extractedPaths).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ path: 'order.status', suggestedKey: 'order_status' }),
          ]),
        );

        const notFoundRes = await service.testOperation('ws_123', {
          method: 'GET',
          url: 'https://orders.example.com/v1/orders/ORD-MISSING',
        });
        expect(notFoundRes.ok).toBe(false);
        expect(notFoundRes.statusCode).toBe(404);
        expect(notFoundRes.error).toBe('HTTP 404');

        // SSRF check blocks metadata/localhost endpoints cleanly
        const ssrfRes = await service.testOperation('ws_123', {
          method: 'GET',
          url: 'http://169.254.169.254/latest/meta-data/',
        });
        expect(ssrfRes.ok).toBe(false);
        expect(ssrfRes.error).toContain('SSRF_BLOCKED');

        const ssrfLoginRes = await service.testOperation('ws_123', {
          method: 'GET',
          url: 'https://orders.example.com/v1/orders/1',
          authType: 'login_token',
          loginUrl: 'http://127.0.0.1:8080/login',
        });
        expect(ssrfLoginRes.ok).toBe(false);
        expect(ssrfLoginRes.authStep?.ok).toBe(false);
        expect(ssrfLoginRes.error).toContain('SSRF_BLOCKED');
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('should allow updating followUpConfig and dynamicConfig on a PUBLISHED flow via updateFlowConfig', async () => {
      const publishedFlow: any = {
        _id: 'flow_pub_1',
        workspaceId: 'ws_123',
        status: 'PUBLISHED',
        isDynamic: true,
        dynamicConfig: { screenData: {}, nextScreenMap: {} },
        followUpConfig: { leadStatusOnSubmit: 'qualified', tagsToAdd: [] },
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(true),
      };
      mockFlowModel.findOne.mockResolvedValueOnce(publishedFlow);

      const updated = await service.updateFlowConfig('ws_123', 'flow_pub_1', {
        followUpConfig: {
          targetWebhookIds: ['wh_1', 'wh_2'],
          externalWebhookUrls: ['https://crm.example.com/hook'],
          webhookTargets: [{ name: 'ERP', url: 'https://erp.example.com/hook' }],
        },
        dynamicConfig: {
          authConfig: { authType: 'bearer', authToken: 'new_tok' },
        },
      });

      expect(updated.followUpConfig.targetWebhookIds).toEqual(['wh_1', 'wh_2']);
      expect(updated.dynamicConfig.authConfig?.authToken).toBe('new_tok');
      expect(publishedFlow.markModified).toHaveBeenCalledWith('dynamicConfig');
      expect(publishedFlow.markModified).toHaveBeenCalledWith('followUpConfig');
      expect(publishedFlow.save).toHaveBeenCalled();
    });

    it('should omit non-HTTPS endpoint_uri on createFlow and persist draft with validation diagnostic on Meta processing warning', async () => {
      const originalFetch = global.fetch;
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ id: 'meta_dyn_local_1' }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({
            error: {
              message: 'Flow JSON has been saved, but processing has failed. Please check the validation errors for details.',
            },
          }),
        });
      global.fetch = mockFetch as any;

      const createdFlow: any = {
        _id: 'flow_dyn_local_1',
        workspaceId: 'ws_123',
        metaFlowId: 'meta_dyn_local_1',
        name: 'Order Status Lookup',
        status: 'DRAFT',
        flowJson: {},
        isDynamic: true,
        endpointUri: 'http://localhost:5173/api/whatsapp-flows/data-exchange/ws_123',
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockFlowModel.create.mockResolvedValueOnce(createdFlow);
      mockFlowModel.findOne.mockResolvedValueOnce(createdFlow);

      try {
        const res = await service.createFlow('ws_123', {
          name: 'Order Status Lookup',
          categories: ['CUSTOMER_SUPPORT'],
          isDynamic: true,
          endpointUri: 'http://localhost:5173/api/whatsapp-flows/data-exchange/ws_123',
          flowJson: {
            version: '6.0',
            data_api_version: '3.0',
            screens: [{ id: 'LOOKUP_SCREEN', title: 'Order Lookup' }],
          },
        });

        expect(mockFetch).toHaveBeenNthCalledWith(
          1,
          'https://graph.facebook.com/v20.0/waba_999/flows',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ name: 'Order Status Lookup', categories: ['CUSTOMER_SUPPORT'] }),
          }),
        );
        expect(res.flowJson?.screens?.[0]?.id).toBe('LOOKUP_SCREEN');
        expect(res.validationErrors).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ error: 'NON_HTTPS_ENDPOINT' }),
          ]),
        );
        expect(createdFlow.save).toHaveBeenCalled();
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('should hydrate flowJson from GET /{FLOW_ID}/assets download_url during syncFromMeta', async () => {
      const originalFetch = global.fetch;
      const hydratedJson = {
        version: '6.0',
        data_api_version: '3.0',
        screens: [{ id: 'MAIN_SCREEN', title: 'Synced Screen' }],
      };
      const mockFetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                id: 'meta_synced_1',
                name: 'Synced Flow',
                categories: ['OTHER'],
                status: 'DRAFT',
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                name: 'flow.json',
                asset_type: 'FLOW_JSON',
                download_url: 'https://scontent.xx.fbcdn.net/flow.json',
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => hydratedJson,
        });
      global.fetch = mockFetch as any;
      mockFlowModel.findOneAndUpdate.mockResolvedValueOnce({});
      const sortMock = jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) });
      mockFlowModel.find.mockReturnValueOnce({ sort: sortMock });

      try {
        await service.syncFromMeta('ws_123');
        expect(mockFetch).toHaveBeenNthCalledWith(
          2,
          'https://graph.facebook.com/v20.0/meta_synced_1/assets',
          expect.objectContaining({ method: 'GET' }),
        );
        expect(mockFlowModel.findOneAndUpdate).toHaveBeenCalledWith(
          { workspaceId: 'ws_123', metaFlowId: 'meta_synced_1' },
          expect.objectContaining({
            $set: expect.objectContaining({
              flowJson: hydratedJson,
              jsonVersion: '6.0',
              isDynamic: true,
            }),
          }),
          { upsert: true, new: true },
        );
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});

