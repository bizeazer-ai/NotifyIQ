import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SubscriptionLockService, PlatformFeature } from './subscription-lock.service.js';
import { Workspace } from '../../database/schemas/workspace.schema.js';
import { SubscriptionPlan } from '../../database/schemas/subscription-plan.schema.js';

describe('SubscriptionLockService', () => {
  let service: SubscriptionLockService;
  let workspaceModel: any;
  let planModel: any;

  beforeEach(async () => {
    workspaceModel = {
      findById: jest.fn(),
    };

    planModel = {
      findOne: jest.fn().mockImplementation((query: { planId: string }) => {
        if (query.planId === 'free') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'free',
              name: 'Free Starter',
              features: {
                broadcasting: false,
                autoReply: false,
                leadsTracker: false,
                outboundWebhooks: false,
                apiKeys: false,
                aiFeatures: false,
              },
            }),
          };
        }
        if (query.planId === 'growth') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'growth',
              name: 'Growth',
              features: {
                broadcasting: true,
                autoReply: true,
                leadsTracker: true,
                outboundWebhooks: true,
                apiKeys: true,
                aiFeatures: true,
              },
            }),
          };
        }
        if (query.planId === 'enterprise') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'enterprise',
              name: 'Enterprise',
              features: {
                broadcasting: true,
                autoReply: true,
                leadsTracker: true,
                outboundWebhooks: true,
                apiKeys: true,
                aiFeatures: true,
                customBranding: true,
              },
            }),
          };
        }
        return { exec: jest.fn().mockResolvedValue(null) };
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionLockService,
        {
          provide: getModelToken(Workspace.name),
          useValue: workspaceModel,
        },
        {
          provide: getModelToken(SubscriptionPlan.name),
          useValue: planModel,
        },
      ],
    }).compile();

    service = module.get<SubscriptionLockService>(SubscriptionLockService);
  });

  describe('assertFeatureAccess', () => {
    it('should throw NotFoundException if workspace does not exist', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.assertFeatureAccess('nonexistent_ws', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if workspace is inactive', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_inactive',
          plan: 'growth',
          active: false,
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_inactive', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing BROADCASTING', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing AUTO_REPLY', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.AUTO_REPLY),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing LEADS_TRACKER', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.LEADS_TRACKER),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing OUTBOUND_WEBHOOKS', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.OUTBOUND_WEBHOOKS),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing API_KEYS', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.API_KEYS),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException for free workspace accessing AI_FEATURES', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_free', PlatformFeature.AI_FEATURES),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should grant access to growth plan workspace', async () => {
      const mockWs = {
        _id: 'ws_growth',
        plan: 'growth',
        active: true,
      };
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockWs),
      });

      const result = await service.assertFeatureAccess('ws_growth', PlatformFeature.BROADCASTING);
      expect(result).toBe(mockWs);
    });

    it('should grant access to enterprise plan workspace', async () => {
      const mockWs = {
        _id: 'ws_enterprise',
        plan: 'enterprise',
        active: true,
      };
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockWs),
      });

      const result = await service.assertFeatureAccess('ws_enterprise', PlatformFeature.API_KEYS);
      expect(result).toBe(mockWs);
    });
  });

  describe('hasFeatureAccess', () => {
    it('should return false for free plan on locked features', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
          active: true,
        }),
      });

      const allowed = await service.hasFeatureAccess('ws_free', PlatformFeature.AUTO_REPLY);
      expect(allowed).toBe(false);
    });

    it('should return true for growth plan on allowed features', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
          active: true,
        }),
      });

      const allowed = await service.hasFeatureAccess('ws_growth', PlatformFeature.AUTO_REPLY);
      expect(allowed).toBe(true);
    });
  });
});
