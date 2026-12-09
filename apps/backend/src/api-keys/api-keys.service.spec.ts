import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ApiKeysService } from './api-keys.service.js';
import { PlatformFeature } from '../common/services/subscription-lock.service.js';

describe('ApiKeysService', () => {
  const workspaceId = '507f1f77bcf86cd799439011';
  let mockApiKeyModel: any;
  let mockSubscriptionLock: any;
  let service: ApiKeysService;

  beforeEach(() => {
    mockApiKeyModel = {
      create: jest.fn().mockImplementation((doc) =>
        Promise.resolve({ _id: 'key_100', createdAt: new Date(), ...doc }),
      ),
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([]),
          }),
        }),
      }),
      findOne: jest.fn(),
      deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    mockSubscriptionLock = {
      assertFeatureAccess: jest.fn().mockResolvedValue(true),
    };

    service = new ApiKeysService(mockApiKeyModel, mockSubscriptionLock);
  });

  it('should create API key with default scopes including flows and return nq_live_ secret once', async () => {
    const created = await service.createApiKey(workspaceId, { name: 'Order Sync Integration' });

    expect(mockSubscriptionLock.assertFeatureAccess).toHaveBeenCalledWith(
      workspaceId,
      PlatformFeature.API_KEYS,
    );
    expect(created.apiKey).toMatch(/^nq_live_[a-f0-9]{48}$/);
    expect(created.keyPrefix).toBe(created.apiKey.slice(0, 16));
    expect(created.scopes).toEqual(['send', 'read', 'webhook', 'flows']);
  });

  it('should reject invalid scopes on creation', async () => {
    await expect(
      service.createApiKey(workspaceId, { name: 'Bad Scopes', scopes: ['admin_root'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should validate a generated API key using extractApiKeyPrefix', async () => {
    const created = await service.createApiKey(workspaceId, {
      name: 'Flow Runner',
      scopes: ['flows', 'read'],
    });
    const savedDoc = mockApiKeyModel.create.mock.calls[0][0];

    mockApiKeyModel.findOne.mockResolvedValue({
      _id: 'key_100',
      workspaceId,
      ...savedDoc,
    });

    const verified = await service.validateApiKey(created.apiKey);
    expect(mockApiKeyModel.findOne).toHaveBeenCalledWith({ keyPrefix: created.keyPrefix });
    expect(verified.scopes).toEqual(['flows', 'read']);

    await expect(service.validateApiKey('nq_live_wrong00000000000000000000')).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
