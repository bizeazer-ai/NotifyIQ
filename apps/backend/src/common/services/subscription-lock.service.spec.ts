import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SubscriptionLockService, PlatformFeature } from './subscription-lock.service.js';
import { Workspace } from '../../database/schemas/workspace.schema.js';
import { SubscriptionPlan } from '../../database/schemas/subscription-plan.schema.js';
import { PlatformFeatureDefinition } from '../../database/schemas/platform-feature.schema.js';

describe('SubscriptionLockService', () => {
  let service: SubscriptionLockService;
  let workspaceModel: any;
  let planModel: any;
  let featureModel: any;

  const featureCatalog: Record<string, any> = {
    broadcasting: {
      key: 'broadcasting',
      name: 'High-throughput broadcast campaigns',
      isActive: true,
    },
    auto_reply: {
      key: 'auto_reply',
      name: 'AI Auto-reply and visual flow automation',
      isActive: true,
    },
    leads_tracker: {
      key: 'leads_tracker',
      name: 'AI Lead intelligence and pipeline tracker',
      isActive: true,
    },
    outbound_webhooks: {
      key: 'outbound_webhooks',
      name: 'Outbound real-time webhooks',
      isActive: true,
    },
    api_keys: {
      key: 'api_keys',
      name: 'Developer REST API keys',
      isActive: true,
    },
    ai_features: {
      key: 'ai_features',
      name: 'Advanced AI features and vector knowledge base',
      isActive: true,
    },
    whatsapp_voice_bot: {
      key: 'whatsapp_voice_bot',
      name: 'AI Voice Bot Automation',
      isActive: true,
    },
    deprecated_beta: {
      key: 'deprecated_beta',
      name: 'Deprecated Beta Module',
      isActive: false,
    },
  };

  beforeEach(async () => {
    workspaceModel = {
      findById: jest.fn(),
      findOneAndUpdate: jest.fn(),
      findByIdAndUpdate: jest.fn(),
    };

    planModel = {
      findOne: jest.fn().mockImplementation((query: { planId: string }) => {
        if (query.planId === 'free') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'free',
              name: 'Free Starter',
              isActive: true,
              entitlements: {
                broadcasting: false,
                auto_reply: false,
                leads_tracker: false,
                outbound_webhooks: false,
                api_keys: false,
                ai_features: false,
                whatsapp_voice_bot: false,
              },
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
              isActive: true,
              entitlements: {
                broadcasting: true,
                auto_reply: true,
                leads_tracker: true,
                outbound_webhooks: true,
                api_keys: true,
                ai_features: true,
                whatsapp_voice_bot: false,
              },
            }),
          };
        }
        if (query.planId === 'enterprise') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'enterprise',
              name: 'Enterprise',
              isActive: true,
              entitlements: {
                broadcasting: true,
                auto_reply: true,
                leads_tracker: true,
                outbound_webhooks: true,
                api_keys: true,
                ai_features: true,
                custom_branding: true,
                whatsapp_voice_bot: true,
                deprecated_beta: true,
              },
            }),
          };
        }
        if (query.planId === 'legacy_plan') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'legacy_plan',
              name: 'Legacy Plan',
              isActive: true,
              features: {
                broadcasting: true,
                autoReply: true,
              },
            }),
          };
        }
        return { exec: jest.fn().mockResolvedValue(null) };
      }),
    };

    featureModel = {
      findOne: jest.fn().mockImplementation((query: { key: string }) => ({
        exec: jest.fn().mockResolvedValue(featureCatalog[query.key] || null),
      })),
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
        {
          provide: getModelToken(PlatformFeatureDefinition.name),
          useValue: featureModel,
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

    it('should throw ForbiddenException for free workspace accessing core locked features', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
          active: true,
        }),
      });

      for (const feat of [
        PlatformFeature.BROADCASTING,
        PlatformFeature.AUTO_REPLY,
        PlatformFeature.LEADS_TRACKER,
        PlatformFeature.OUTBOUND_WEBHOOKS,
        PlatformFeature.API_KEYS,
        PlatformFeature.AI_FEATURES,
      ]) {
        await expect(service.assertFeatureAccess('ws_free', feat)).rejects.toThrow(
          ForbiddenException,
        );
      }
    });

    it('should grant access to growth plan workspace', async () => {
      const mockWs = { _id: 'ws_growth', plan: 'growth', active: true };
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockWs),
      });

      const result = await service.assertFeatureAccess('ws_growth', PlatformFeature.BROADCASTING);
      expect(result).toBe(mockWs);
    });

    it('should dynamically authorize brand-new admin-created features without modifying lock service', async () => {
      const mockEnterpriseWs = { _id: 'ws_ent', plan: 'enterprise', active: true };
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockEnterpriseWs),
      });

      const result = await service.assertFeatureAccess('ws_ent', 'whatsapp_voice_bot');
      expect(result).toBe(mockEnterpriseWs);

      // Growth does not have whatsapp_voice_bot enabled -> denied with DB display label
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_growth', plan: 'growth', active: true }),
      });

      await expect(
        service.assertFeatureAccess('ws_growth', 'whatsapp_voice_bot'),
      ).rejects.toThrow('AI Voice Bot Automation is not available on your current plan (Growth)');
    });

    it('should deny globally disabled features even if enabled on plan entitlements', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_ent', plan: 'enterprise', active: true }),
      });

      await expect(
        service.assertFeatureAccess('ws_ent', 'deprecated_beta'),
      ).rejects.toThrow('Deprecated Beta Module is currently disabled on this platform.');
    });

    it('should support legacy plan documents without entitlements via camelCase features fallback', async () => {
      const mockWs = { _id: 'ws_legacy', plan: 'legacy_plan', active: true };
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockWs),
      });

      const result = await service.assertFeatureAccess('ws_legacy', PlatformFeature.AUTO_REPLY);
      expect(result).toBe(mockWs);

      await expect(
        service.assertFeatureAccess('ws_legacy', PlatformFeature.API_KEYS),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should FAIL CLOSED with ForbiddenException when workspace plan does not exist in DB (never fail open)', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_unknown_plan',
          plan: 'nonexistent_paid_tier',
          active: true,
        }),
      });

      await expect(
        service.assertFeatureAccess('ws_unknown_plan', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should FAIL CLOSED with ServiceUnavailableException when plan DB lookup throws an error', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_db_err',
          plan: 'enterprise',
          active: true,
        }),
      });
      planModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockRejectedValue(new Error('MongoDB connection timed out')),
      });

      await expect(
        service.assertFeatureAccess('ws_db_err', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('should FAIL CLOSED with ServiceUnavailableException if SubscriptionPlan model is unavailable', async () => {
      const moduleWithoutPlans = await Test.createTestingModule({
        providers: [
          SubscriptionLockService,
          { provide: getModelToken(Workspace.name), useValue: workspaceModel },
        ],
      }).compile();
      const isolatedService = moduleWithoutPlans.get<SubscriptionLockService>(
        SubscriptionLockService,
      );

      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_ent',
          plan: 'enterprise',
          active: true,
        }),
      });

      await expect(
        isolatedService.assertFeatureAccess('ws_ent', PlatformFeature.BROADCASTING),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('hasFeatureAccess', () => {
    it('should return false for free plan on locked features', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_free', plan: 'free', active: true }),
      });

      const allowed = await service.hasFeatureAccess('ws_free', PlatformFeature.AUTO_REPLY);
      expect(allowed).toBe(false);
    });

    it('should return true for enterprise plan on dynamically added custom feature', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_ent', plan: 'enterprise', active: true }),
      });

      const allowed = await service.hasFeatureAccess('ws_ent', 'whatsapp_voice_bot');
      expect(allowed).toBe(true);
    });

    it('should return false (fail closed) when plan lookup fails', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_missing', plan: 'ghost_tier', active: true }),
      });

      const allowed = await service.hasFeatureAccess('ws_missing', PlatformFeature.BROADCASTING);
      expect(allowed).toBe(false);
    });
  });

  describe('storage quota locks, reservations, and usage tracking', () => {
    it('returns accurate storage summary using plan storageLimitBytes and override', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
          active: true,
          storageUsedBytes: 512 * 1024 * 1024,
          storageReservedBytes: 0,
          storageLimitOverrideBytes: null,
        }),
      });

      const summary = await service.getStorageSummary('ws_growth');
      expect(summary.plan).toBe('growth');
      expect(summary.limitBytes).toBe(2 * 1024 * 1024 * 1024);
      expect(summary.usedBytes).toBe(512 * 1024 * 1024);
      expect(summary.percentage).toBe(25);
      expect(summary.isOverridden).toBe(false);

      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
          active: true,
          storageUsedBytes: 1000,
          storageReservedBytes: 0,
          storageLimitOverrideBytes: 4000,
        }),
      });

      const overridden = await service.getStorageSummary('ws_growth');
      expect(overridden.limitBytes).toBe(4000);
      expect(overridden.percentage).toBe(25);
      expect(overridden.isOverridden).toBe(true);
    });

    it('atomically reserves storage quota and commits / releases / decrements usage', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
          active: true,
          storageUsedBytes: 1024,
          storageReservedBytes: 0,
          storageLimitOverrideBytes: null,
        }),
      });

      workspaceModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
          active: true,
          storageUsedBytes: 1024,
          storageReservedBytes: 2048,
          storageLimitOverrideBytes: null,
        }),
      });

      const reservation = await service.reserveStorageQuota('ws_free', 2048);
      expect(reservation.reservedBytes).toBe(2048);
      expect(reservation.limitBytes).toBe(100 * 1024 * 1024);
      expect(workspaceModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: 'ws_free',
          $expr: expect.any(Object),
        }),
        { $inc: { storageReservedBytes: 2048 } },
        { new: true },
      );

      // Commit reservation
      workspaceModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_free' }),
      });
      await service.commitStorageReservation('ws_free', 2048);
      expect(workspaceModel.findOneAndUpdate).toHaveBeenLastCalledWith(
        { _id: 'ws_free', storageReservedBytes: { $gte: 2048 } },
        { $inc: { storageReservedBytes: -2048, storageUsedBytes: 2048 } },
        { new: true },
      );

      // Release reservation fallback clamps to 0 if reserved < bytes
      workspaceModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });
      workspaceModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_free', storageReservedBytes: 0 }),
      });
      await service.releaseStorageReservation('ws_free', 5000);
      expect(workspaceModel.findByIdAndUpdate).toHaveBeenCalledWith(
        'ws_free',
        { $set: { storageReservedBytes: 0 } },
        { new: true },
      );

      // Decrement usage clamps at 0 if used < bytes
      workspaceModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });
      workspaceModel.findByIdAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({ _id: 'ws_free', storageUsedBytes: 0 }),
      });
      await service.decrementStorageUsage('ws_free', 9999);
      expect(workspaceModel.findByIdAndUpdate).toHaveBeenLastCalledWith(
        'ws_free',
        { $set: { storageUsedBytes: 0 } },
        { new: true },
      );
    });

    it('throws structured 413 PayloadTooLargeException when atomic quota reservation fails due to exceeded limit', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
          active: true,
          storageUsedBytes: 99 * 1024 * 1024,
          storageReservedBytes: 512 * 1024,
          storageLimitOverrideBytes: null,
        }),
      });

      workspaceModel.findOneAndUpdate.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(null),
      });

      try {
        await service.reserveStorageQuota('ws_free', 2 * 1024 * 1024);
        fail('Expected PayloadTooLargeException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(PayloadTooLargeException);
        const body = err.getResponse();
        expect(body.code).toBe('STORAGE_QUOTA_EXCEEDED');
        expect(body.statusCode).toBe(413);
        expect(body.details).toEqual(
          expect.objectContaining({
            plan: 'free',
            requestedBytes: 2 * 1024 * 1024,
            limitBytes: 100 * 1024 * 1024,
            upgradeRequired: true,
          }),
        );
      }
    });
  });
});
