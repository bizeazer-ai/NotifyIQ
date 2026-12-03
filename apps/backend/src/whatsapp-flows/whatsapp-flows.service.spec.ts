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
  });
});

