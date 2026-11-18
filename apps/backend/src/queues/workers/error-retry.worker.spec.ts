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

import { ErrorRetryWorker } from './error-retry.worker.js';
import { QueueService, QueueName } from '../queue.service.js';
import { ErrorRetryLog } from '../../database/schemas/error-retry-log.schema.js';
import { Workspace } from '../../database/schemas/workspace.schema.js';
import { Message } from '../../database/schemas/message.schema.js';
import { encrypt } from '../../lib/utils/encryption.js';

describe('ErrorRetryWorker', () => {
  let worker: ErrorRetryWorker;
  let processor: Function;

  const mockQueueService = {
    createWorker: jest.fn().mockImplementation((name, processor) => ({
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(true),
      processor,
    })),
    addJob: jest.fn().mockResolvedValue(true),
  };

  const mockWorkspace = {
    _id: 'ws_123',
    waba: {
      phoneNumberId: 'phone_123',
      accessToken: encrypt('EAABmocktoken'),
    },
  };

  const mockRetryLog: any = {
    _id: 'log_123',
    workspaceId: 'ws_123',
    messageId: 'msg_123',
    attemptCount: 0,
    maxAttempts: 3,
    status: 'pending',
    payload: {
      to: '+919876543210',
      type: 'text',
      body: 'Hello retry',
    },
    save: jest.fn().mockResolvedValue(true),
  };

  const mockErrorRetryLogModel = {
    findById: jest.fn().mockResolvedValue(mockRetryLog),
  };

  const mockWorkspaceModel = {
    findById: jest.fn().mockResolvedValue(mockWorkspace),
  };

  const mockMessageModel = {
    findByIdAndUpdate: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRetryLog.status = 'pending';
    mockRetryLog.attemptCount = 0;
    mockRetryLog.lastError = null;

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ messages: [{ id: 'wamid_retry_999' }] }),
    } as any);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ErrorRetryWorker,
        { provide: QueueService, useValue: mockQueueService },
        { provide: getModelToken(ErrorRetryLog.name), useValue: mockErrorRetryLogModel },
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
      ],
    }).compile();

    worker = module.get<ErrorRetryWorker>(ErrorRetryWorker);
    worker.onModuleInit();
    processor = (worker as any).worker.processor;
  });

  it('should decrypt tenant token and dispatch retry with tenant phone ID', async () => {
    const jobData = {
      data: {
        errorRetryLogId: 'log_123',
      },
    };

    const result = await processor(jobData);

    expect(mockErrorRetryLogModel.findById).toHaveBeenCalledWith('log_123');
    expect(mockWorkspaceModel.findById).toHaveBeenCalledWith('ws_123');
    expect(global.fetch).toHaveBeenCalledWith(
      'https://graph.facebook.com/v20.0/phone_123/messages',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer EAABmocktoken',
        }),
      }),
    );
    expect(mockMessageModel.findByIdAndUpdate).toHaveBeenCalledWith('msg_123', {
      waMessageId: 'wamid_retry_999',
      status: 'sent',
    });
    expect(result).toEqual({ success: true, waMessageId: 'wamid_retry_999' });
    expect(mockRetryLog.status).toBe('resolved');
  });

  it('should fail explicitly if workspace credentials are missing', async () => {
    mockWorkspaceModel.findById.mockResolvedValueOnce({
      _id: 'ws_123',
      waba: null,
    });

    const jobData = {
      data: {
        errorRetryLogId: 'log_123',
      },
    };

    await expect(processor(jobData)).rejects.toThrow('WABA credentials are missing');
  });
});
