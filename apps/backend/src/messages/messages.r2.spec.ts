jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret-for-signed-media',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
    META_ACCESS_TOKEN: '',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException, PayloadTooLargeException, UnauthorizedException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';
import { QueueService } from '../queues/queue.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { SubscriptionLockService } from '../common/services/subscription-lock.service.js';
import { R2StorageService } from '../storage/r2-storage.service.js';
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

describe('Messages R2 Migration, Storage Quota & Security Fixes', () => {
  let controller: MessagesController;
  let service: MessagesService;

  const mockWorkspaceModel = {
    findById: jest.fn().mockResolvedValue({
      _id: 'ws_1',
      plan: 'growth',
      waba: { phoneNumberId: 'phone_1', businessAccountId: 'waba_1' },
    }),
  };

  const mockContactModel = {
    find: jest.fn(),
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockImplementation((d) => Promise.resolve({ _id: 'c_new', ...d })),
  };

  const mockConversationModel = {
    findOne: jest.fn().mockResolvedValue({
      _id: 'conv_1',
      workspaceId: 'ws_1',
      lastMessageAt: new Date(),
      save: jest.fn().mockResolvedValue(undefined),
    }),
    create: jest.fn(),
  };

  const mockMessageModel = {
    findOne: jest.fn(),
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ mediaSizeBytes: 1024 }]),
      }),
    }),
    create: jest.fn().mockImplementation((d) => Promise.resolve({ _id: 'msg_1', ...d })),
    updateMany: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
  };

  const mockR2StorageService = {
    isMockMode: jest.fn().mockReturnValue(false),
    buildObjectKey: jest.fn((wsId: string, cat: string, name: string) => `workspaces/${wsId}/${cat}/obj_${name}`),
    validateKey: jest.fn((k: string) => k.replace(/^\/+/, '')),
    uploadObject: jest.fn().mockResolvedValue({
      key: 'workspaces/ws_1/media/obj_photo.png',
      bucket: 'test-bucket',
      provider: 'r2',
      sizeBytes: 1024,
    }),
    getSignedDownloadUrl: jest.fn().mockResolvedValue({
      url: 'https://r2.example.com/signed-media',
      expiresInSeconds: 3600,
      provider: 'r2',
    }),
    getObjectStream: jest.fn().mockResolvedValue({
      stream: Readable.from(Buffer.from('media-bytes')),
      contentType: 'image/png',
      contentLength: 11,
      provider: 'r2',
    }),
    getObjectBuffer: jest.fn().mockResolvedValue({
      buffer: Buffer.from('media-bytes'),
      contentType: 'image/png',
      contentLength: 11,
      provider: 'r2',
    }),
    deleteObject: jest.fn().mockResolvedValue({ deleted: true, provider: 'r2' }),
  };

  const mockSubscriptionLockService = {
    assertFeatureAccess: jest.fn().mockResolvedValue(true),
    getStorageSummary: jest.fn().mockResolvedValue({
      usedBytes: 2048,
      reservedBytes: 0,
      limitBytes: 2 * 1024 * 1024 * 1024,
      remainingBytes: 2 * 1024 * 1024 * 1024 - 2048,
      percentage: 0.01,
      plan: 'growth',
      planName: 'Growth',
      isOverridden: false,
    }),
    reserveStorageQuota: jest.fn().mockResolvedValue({
      reservedBytes: 1024,
      limitBytes: 2 * 1024 * 1024 * 1024,
      remainingBytes: 2 * 1024 * 1024 * 1024 - 1024,
      plan: 'growth',
      planName: 'Growth',
    }),
    commitStorageReservation: jest.fn().mockResolvedValue(undefined),
    releaseStorageReservation: jest.fn().mockResolvedValue(undefined),
    decrementStorageUsage: jest.fn().mockResolvedValue(undefined),
  };

  const mockCampaignModel = {
    create: jest.fn().mockResolvedValue({ _id: 'camp_1', name: 'C', campaignMode: 'broadcast', status: 'processing', totalTargeted: 1 }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.MOCK_SERVICES = 'true';

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MessagesController],
      providers: [
        MessagesService,
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: getModelToken(ErrorRetryLog.name), useValue: {} },
        { provide: getModelToken(Campaign.name), useValue: mockCampaignModel },
        { provide: getModelToken(Flow.name), useValue: {} },
        { provide: getModelToken(CampaignFlowSession.name), useValue: {} },
        { provide: getModelToken(WhatsappFlow.name), useValue: {} },
        { provide: getModelToken(WhatsappFlowDispatch.name), useValue: {} },
        { provide: getModelToken(WhatsappFlowSubmission.name), useValue: {} },
        { provide: getModelToken(ApiKey.name), useValue: {} },
        { provide: QueueService, useValue: { addJob: jest.fn().mockResolvedValue({ id: 'j1' }) } },
        { provide: SocketGateway, useValue: { emitToWorkspace: jest.fn() } },
        { provide: SubscriptionLockService, useValue: mockSubscriptionLockService },
        { provide: R2StorageService, useValue: mockR2StorageService },
      ],
    }).compile();

    controller = module.get<MessagesController>(MessagesController);
    service = module.get<MessagesService>(MessagesService);
  });

  afterEach(() => {
    delete process.env.MOCK_SERVICES;
  });

  it('returns workspace storage summary via GET /api/messages/storage', async () => {
    const req: any = { workspaceId: 'ws_1' };
    const res = await controller.getStorageSummary(req);
    expect(mockSubscriptionLockService.getStorageSummary).toHaveBeenCalledWith('ws_1');
    expect(res.data).toEqual(
      expect.objectContaining({
        usedBytes: 2048,
        limitBytes: 2 * 1024 * 1024 * 1024,
        plan: 'growth',
      }),
    );
  });

  it('uploads media buffer to R2 with atomic quota lock and returns signedUrl + key', async () => {
    const buffer = Buffer.alloc(1024, 1);
    const req: any = { workspaceId: 'ws_1' };
    const res = await controller.uploadMedia(req, {
      buffer,
      originalname: 'photo.png',
      mimetype: 'image/png',
      size: 1024,
    } as any);

    expect(mockSubscriptionLockService.reserveStorageQuota).toHaveBeenCalledWith('ws_1', 1024);
    expect(mockR2StorageService.uploadObject).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'workspaces/ws_1/media/obj_photo.png',
        body: buffer,
        contentType: 'image/png',
      }),
    );
    expect(mockSubscriptionLockService.commitStorageReservation).toHaveBeenCalledWith('ws_1', 1024);
    expect(res.data.key).toBe('workspaces/ws_1/media/obj_photo.png');
    expect(res.data.signedUrl).toBe('https://r2.example.com/signed-media');
  });

  it('rejects upload before R2 call when storage quota is exceeded and releases reservation on R2 error', async () => {
    mockSubscriptionLockService.reserveStorageQuota.mockRejectedValueOnce(
      new PayloadTooLargeException({ code: 'STORAGE_QUOTA_EXCEEDED', statusCode: 413 }),
    );

    await expect(
      service.uploadMediaBuffer('ws_1', Buffer.from('abc'), 'a.png', 'image/png'),
    ).rejects.toThrow(PayloadTooLargeException);
    expect(mockR2StorageService.uploadObject).not.toHaveBeenCalled();

    mockR2StorageService.uploadObject.mockRejectedValueOnce(new Error('R2 timeout'));
    await expect(
      service.uploadMediaBuffer('ws_1', Buffer.from('abc'), 'a.png', 'image/png'),
    ).rejects.toThrow('R2 timeout');
    expect(mockSubscriptionLockService.releaseStorageReservation).toHaveBeenCalledWith('ws_1', 3);
  });

  it('deletes R2 media and decrements workspace storageUsedBytes', async () => {
    const res = await controller.deleteMedia(
      { workspaceId: 'ws_1' } as any,
      'workspaces/ws_1/media/obj_photo.png',
    );
    expect(mockR2StorageService.deleteObject).toHaveBeenCalledWith('workspaces/ws_1/media/obj_photo.png');
    expect(mockSubscriptionLockService.decrementStorageUsage).toHaveBeenCalledWith('ws_1', 1024);
    expect(res.data.releasedBytes).toBe(1024);
  });

  it('blocks cross-tenant media key access and invalid HMAC media signatures', async () => {
    await expect(
      service.getMediaDownloadStream('ws_1', 'm1', 'workspaces/ws_other/media/secret.png'),
    ).rejects.toThrow(ForbiddenException);

    const tokenData = service.generateSignedMediaToken('ws_1', 'm1', 'workspaces/ws_1/media/a.png', 300);
    const verified = service.verifySignedMediaToken({
      workspaceId: 'ws_1',
      mediaId: 'm1',
      key: 'workspaces/ws_1/media/a.png',
      exp: String(tokenData.exp),
      sig: tokenData.sig,
    });
    expect(verified.workspaceId).toBe('ws_1');

    expect(() =>
      service.verifySignedMediaToken({
        workspaceId: 'ws_1',
        mediaId: 'm1',
        key: 'workspaces/ws_1/media/a.png',
        exp: String(tokenData.exp),
        sig: 'tampered_sig',
      }),
    ).toThrow(UnauthorizedException);
  });

  it('filters launchCampaign payload.contactIds strictly to workspaceId and respects MOCK_SERVICES in sendTextMessage', async () => {
    const validId1 = '507f1f77bcf86cd799439011';
    const crossTenantId = '507f1f77bcf86cd799439099';
    mockContactModel.find.mockReturnValueOnce({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([{ _id: validId1 }]),
      }),
    });

    const campRes = await service.launchCampaign('ws_1', {
      name: 'Tenant Scoped',
      templateName: 'hello',
      contactIds: [validId1, crossTenantId],
    });
    expect(mockContactModel.find).toHaveBeenCalledWith({
      _id: { $in: [validId1, crossTenantId] },
      workspaceId: 'ws_1',
    });
    expect(campRes.totalTargeted).toBe(1);

    const textMsg = await service.sendTextMessage('ws_1', {
      to: '+919876543210',
      body: 'Mock mode check',
    });
    expect(textMsg.waMessageId).toMatch(/^wamid\.mock_outbound_/);
  });
});
