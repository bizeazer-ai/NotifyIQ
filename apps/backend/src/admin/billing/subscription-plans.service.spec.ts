import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { SubscriptionPlansService, DEFAULT_SUBSCRIPTION_PLANS } from './subscription-plans.service.js';
import {
  DEFAULT_SUBSCRIPTION_PLANS as CONSTANT_PLANS,
  PLAN_STORAGE_LIMITS_BYTES,
} from './constants/subscription-plans.constant.js';
import { SubscriptionPlan } from '../../database/schemas/subscription-plan.schema.js';

describe('SubscriptionPlansService', () => {
  let service: SubscriptionPlansService;
  let planModel: any;

  beforeEach(async () => {
    planModel = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriptionPlansService,
        {
          provide: getModelToken(SubscriptionPlan.name),
          useValue: planModel,
        },
      ],
    }).compile();

    service = module.get<SubscriptionPlansService>(SubscriptionPlansService);
  });

  describe('seedDefaultPlansIfEmpty', () => {
    it('should seed plans that do not exist yet', async () => {
      planModel.findOne.mockResolvedValue(null);
      planModel.create.mockImplementation((dto) => Promise.resolve({ ...dto, _id: 'plan_id' }));

      await service.seedDefaultPlansIfEmpty();
      expect(planModel.create).toHaveBeenCalledTimes(DEFAULT_SUBSCRIPTION_PLANS.length);
    });

    it('should not recreate plans if they already exist', async () => {
      planModel.findOne.mockResolvedValue({ planId: 'growth' });

      await service.seedDefaultPlansIfEmpty();
      expect(planModel.create).not.toHaveBeenCalled();
    });
  });

  describe('listPlans', () => {
    it('should return plans sorted by price', async () => {
      const mockList = [{ planId: 'free' }, { planId: 'growth' }];
      planModel.find.mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockList),
        }),
      });

      const result = await service.listPlans({ isActive: true });
      expect(result).toBe(mockList);
      expect(planModel.find).toHaveBeenCalledWith({ isActive: true });
    });
  });

  describe('getPlan', () => {
    it('should throw NotFoundException if plan not found', async () => {
      planModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(service.getPlan('unknown')).rejects.toThrow(NotFoundException);
    });

    it('should return plan when found', async () => {
      const mockPlan = { planId: 'growth', name: 'Growth' };
      planModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockPlan),
      });

      const result = await service.getPlan('growth');
      expect(result).toBe(mockPlan);
    });
  });

  describe('createPlan', () => {
    it('should throw ConflictException if planId already exists', async () => {
      planModel.findOne.mockResolvedValue({ planId: 'custom' });

      await expect(
        service.createPlan({
          planId: 'custom',
          name: 'Custom',
          priceMonthlyInr: 1000,
          priceMonthlyUsd: 15,
          priceYearlyInr: 10000,
          priceYearlyUsd: 150,
          aiMonthlyTokenLimit: 100000,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should create new plan when planId is unique', async () => {
      planModel.findOne.mockResolvedValue(null);
      const mockCreated = { planId: 'custom', name: 'Custom Tier' };
      planModel.create.mockResolvedValue(mockCreated);

      const result = await service.createPlan({
        planId: 'custom',
        name: 'Custom Tier',
        priceMonthlyInr: 1000,
        priceMonthlyUsd: 15,
        priceYearlyInr: 10000,
        priceYearlyUsd: 150,
        aiMonthlyTokenLimit: 100000,
      });

      expect(result).toBe(mockCreated);
    });
  });

  describe('updatePlan', () => {
    it('should update plan fields and save', async () => {
      const mockPlan: any = {
        planId: 'growth',
        name: 'Growth',
        features: { broadcasting: true },
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(undefined),
      };
      planModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockPlan),
      });

      const updated = await service.updatePlan('growth', {
        name: 'Growth Pro',
        aiMonthlyTokenLimit: 750000,
        features: { autoReply: true },
      });

      expect(mockPlan.name).toBe('Growth Pro');
      expect(mockPlan.aiMonthlyTokenLimit).toBe(750000);
      expect(mockPlan.features.autoReply).toBe(true);
      expect(mockPlan.save).toHaveBeenCalled();
    });
  });

  describe('togglePlan', () => {
    it('should invert isActive state and save', async () => {
      const mockPlan: any = {
        planId: 'growth',
        isActive: true,
        save: jest.fn().mockResolvedValue(undefined),
      };
      planModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockPlan),
      });

      const result = await service.togglePlan('growth');
      expect(result.isActive).toBe(false);
      expect(mockPlan.save).toHaveBeenCalled();
    });
  });

  describe('Sprint 2: External Constants, Multi-Currency Pricing & Dynamic Entitlements', () => {
    it('should source DEFAULT_SUBSCRIPTION_PLANS from dedicated constant file with currencyPricing and entitlements', () => {
      expect(DEFAULT_SUBSCRIPTION_PLANS).toBe(CONSTANT_PLANS);
      const growth = CONSTANT_PLANS.find((p) => p.planId === 'growth');
      expect(growth?.currencyPricing?.INR).toEqual({ monthly: 3999, yearly: 38390 });
      expect(growth?.currencyPricing?.EUR).toEqual({ monthly: 45, yearly: 432 });
      expect(growth?.entitlements?.broadcasting).toBe(true);
      expect(growth?.entitlements?.custom_branding).toBe(false);
    });

    it('should persist arbitrary ISO-4217 currencies and custom dynamic entitlements on createPlan', async () => {
      planModel.findOne.mockResolvedValue(null);
      planModel.create.mockImplementation((doc: any) => Promise.resolve(doc));

      const created = await service.createPlan({
        planId: 'global-pro',
        name: 'Global Pro',
        aiMonthlyTokenLimit: 1_000_000,
        currencyPricing: {
          eur: { monthly: 79, yearly: 790 },
          jpy: { monthly: 12000, yearly: 120000 },
        },
        entitlements: {
          broadcasting: true,
          whatsapp_voice_ai: true,
        },
      });

      expect(created.currencyPricing).toEqual({
        EUR: { monthly: 79, yearly: 790 },
        JPY: { monthly: 12000, yearly: 120000 },
      });
      expect(created.entitlements).toEqual(
        expect.objectContaining({
          broadcasting: true,
          whatsapp_voice_ai: true,
        }),
      );
      expect(created.features.broadcasting).toBe(true);
    });

    it('should reject invalid ISO-4217 currency codes in currencyPricing', async () => {
      planModel.findOne.mockResolvedValue(null);

      await expect(
        service.createPlan({
          planId: 'bad-currency',
          name: 'Bad Currency',
          aiMonthlyTokenLimit: 1000,
          currencyPricing: {
            DOLLARS: { monthly: 10, yearly: 100 },
          },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should sync entitlements bidirectionally when updating features or entitlements', async () => {
      const mockPlan: any = {
        planId: 'growth',
        name: 'Growth',
        currencyPricing: { INR: { monthly: 3999, yearly: 38390 } },
        features: { broadcasting: true, autoReply: false },
        entitlements: { broadcasting: true, auto_reply: false },
        markModified: jest.fn(),
        save: jest.fn().mockResolvedValue(undefined),
      };
      planModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockPlan),
      });

      await service.updatePlan('growth', {
        currencyPricing: {
          INR: { monthly: 4499, yearly: 44990 },
          GBP: { monthly: 42, yearly: 420 },
        },
        entitlements: {
          auto_reply: true,
          custom_crm_sync: true,
        },
      });

      expect(mockPlan.priceMonthlyInr).toBe(4499);
      expect(mockPlan.currencyPricing.GBP).toEqual({ monthly: 42, yearly: 420 });
      expect(mockPlan.features.autoReply).toBe(true);
      expect(mockPlan.entitlements.custom_crm_sync).toBe(true);
      expect(mockPlan.markModified).toHaveBeenCalledWith('currencyPricing');
      expect(mockPlan.markModified).toHaveBeenCalledWith('entitlements');
    });

    it('defines storageLimitBytes for Free/Starter/Growth/Pro/Enterprise and persists custom storageLimitBytes', async () => {
      expect(PLAN_STORAGE_LIMITS_BYTES.free).toBe(100 * 1024 * 1024);
      expect(PLAN_STORAGE_LIMITS_BYTES.starter).toBe(500 * 1024 * 1024);
      expect(PLAN_STORAGE_LIMITS_BYTES.growth).toBe(2 * 1024 * 1024 * 1024);
      expect(PLAN_STORAGE_LIMITS_BYTES.pro).toBe(10 * 1024 * 1024 * 1024);
      expect(PLAN_STORAGE_LIMITS_BYTES.enterprise).toBe(25 * 1024 * 1024 * 1024);

      const freePlan = CONSTANT_PLANS.find((p) => p.planId === 'free');
      const growthPlan = CONSTANT_PLANS.find((p) => p.planId === 'growth');
      const enterprisePlan = CONSTANT_PLANS.find((p) => p.planId === 'enterprise');
      expect(freePlan?.storageLimitBytes).toBe(PLAN_STORAGE_LIMITS_BYTES.free);
      expect(growthPlan?.storageLimitBytes).toBe(PLAN_STORAGE_LIMITS_BYTES.growth);
      expect(enterprisePlan?.storageLimitBytes).toBe(PLAN_STORAGE_LIMITS_BYTES.enterprise);

      planModel.findOne.mockResolvedValue(null);
      planModel.create.mockImplementation((doc: any) => Promise.resolve(doc));

      const created = await service.createPlan({
        planId: 'pro',
        name: 'Pro Tier',
        aiMonthlyTokenLimit: 2_000_000,
        storageLimitBytes: 15 * 1024 * 1024 * 1024,
      });

      expect(created.storageLimitBytes).toBe(15 * 1024 * 1024 * 1024);
    });
  });
});
