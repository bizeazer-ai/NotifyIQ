import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test_secret',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
  },
}));

import { AudioWorker } from './audio.worker.js';
import { QueueService, QueueName } from '../queue.service.js';
import { WhisperService } from '../../ai/whisper.service.js';
import { SubscriptionLockService, PlatformFeature } from '../../common/services/subscription-lock.service.js';
import { AiUsageService } from '../../ai/ai-usage.service.js';
import { Message } from '../../database/schemas/message.schema.js';
import { Workspace } from '../../database/schemas/workspace.schema.js';

describe('AudioWorker', () => {
  let worker: AudioWorker;
  let queueService: any;
  let whisperService: any;
  let subscriptionLockService: any;
  let aiUsageService: any;
  let messageModel: any;
  let workspaceModel: any;

  beforeEach(async () => {
    queueService = {
      createWorker: jest.fn().mockReturnValue({
        on: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      }),
    };

    whisperService = {
      transcribeAudio: jest.fn().mockResolvedValue('Hello, this is a test voice note message.'),
    };

    subscriptionLockService = {
      hasFeatureAccess: jest.fn().mockResolvedValue(true),
    };

    aiUsageService = {
      checkAndConsumeTokens: jest.fn().mockResolvedValue({ allowed: true }),
      recordUsage: jest.fn().mockResolvedValue({}),
    };

    messageModel = {
      findById: jest.fn(),
    };

    workspaceModel = {
      findById: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AudioWorker,
        { provide: QueueService, useValue: queueService },
        { provide: WhisperService, useValue: whisperService },
        { provide: SubscriptionLockService, useValue: subscriptionLockService },
        { provide: AiUsageService, useValue: aiUsageService },
        { provide: getModelToken(Message.name), useValue: messageModel },
        { provide: getModelToken(Workspace.name), useValue: workspaceModel },
      ],
    }).compile();

    worker = module.get<AudioWorker>(AudioWorker);
  });

  it('should initialize worker on QueueName.AUDIO_PROCESSOR with concurrency 5', () => {
    worker.onModuleInit();
    expect(queueService.createWorker).toHaveBeenCalledWith(
      QueueName.AUDIO_PROCESSOR,
      expect.any(Function),
      { concurrency: 5 },
    );
  });

  describe('processJob', () => {
    it('should skip job if messageId is missing', async () => {
      const result = await worker.processJob({
        id: 'job_1',
        data: {},
      });
      expect(result).toEqual({ skipped: true, reason: 'missing_message_id' });
    });

    it('should skip transcription if workspace is locked out of AI_FEATURES', async () => {
      subscriptionLockService.hasFeatureAccess.mockResolvedValue(false);

      const result = await worker.processJob({
        id: 'job_2',
        data: {
          messageId: 'msg_100',
          workspaceId: 'ws_free',
        },
      });

      expect(subscriptionLockService.hasFeatureAccess).toHaveBeenCalledWith('ws_free', PlatformFeature.AI_FEATURES);
      expect(result).toEqual({ skipped: true, reason: 'subscription_locked' });
      expect(whisperService.transcribeAudio).not.toHaveBeenCalled();
    });

    it('should successfully transcribe audio and record AI usage when access is granted', async () => {
      subscriptionLockService.hasFeatureAccess.mockResolvedValue(true);

      const result = await worker.processJob({
        id: 'job_3',
        data: {
          messageId: 'msg_200',
          mediaId: 'meta_media_777',
          workspaceId: 'ws_growth',
        },
      });

      expect(subscriptionLockService.hasFeatureAccess).toHaveBeenCalledWith('ws_growth', PlatformFeature.AI_FEATURES);
      expect(aiUsageService.checkAndConsumeTokens).toHaveBeenCalledWith('ws_growth', 250);
      expect(whisperService.transcribeAudio).toHaveBeenCalledWith('msg_200', expect.any(Buffer));
      expect(aiUsageService.recordUsage).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_growth',
          feature: 'transcription',
          model: 'whisper-1',
        }),
      );
      expect(result).toEqual({
        messageId: 'msg_200',
        workspaceId: 'ws_growth',
        transcript: 'Hello, this is a test voice note message.',
        success: true,
      });
    });

    it('should resolve workspaceId from database if missing in job payload', async () => {
      messageModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'msg_300',
          workspaceId: 'ws_resolved_456',
        }),
      });

      const result = await worker.processJob({
        id: 'job_4',
        data: {
          messageId: 'msg_300',
        },
      });

      expect(messageModel.findById).toHaveBeenCalledWith('msg_300');
      expect(result.workspaceId).toBe('ws_resolved_456');
      expect(result.success).toBe(true);
    });
  });
});
