import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AiUsageService } from './ai-usage.service.js';
import { AiUsageEvent } from '../database/schemas/ai-usage-event.schema.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { SubscriptionPlan } from '../database/schemas/subscription-plan.schema.js';

describe('AiUsageService', () => {
  let service: AiUsageService;
  let aiUsageModel: any;
  let workspaceModel: any;
  let planModel: any;

  beforeEach(async () => {
    aiUsageModel = {
      aggregate: jest.fn(),
      create: jest.fn(),
      find: jest.fn(),
    };

    workspaceModel = {
      findById: jest.fn(),
      updateOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({}),
      }),
    };

    planModel = {
      findOne: jest.fn().mockImplementation((query: { planId: string }) => {
        if (query.planId === 'free') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'free',
              aiMonthlyTokenLimit: 0,
              aiMonthlySpendCapUsd: 0,
            }),
          };
        }
        if (query.planId === 'growth') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'growth',
              aiMonthlyTokenLimit: 500000,
              aiMonthlySpendCapUsd: 25,
            }),
          };
        }
        if (query.planId === 'enterprise') {
          return {
            exec: jest.fn().mockResolvedValue({
              planId: 'enterprise',
              aiMonthlyTokenLimit: 5000000,
              aiMonthlySpendCapUsd: 150,
            }),
          };
        }
        return { exec: jest.fn().mockResolvedValue(null) };
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AiUsageService,
        {
          provide: getModelToken(AiUsageEvent.name),
          useValue: aiUsageModel,
        },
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

    service = module.get<AiUsageService>(AiUsageService);
  });

  describe('getMonthlyLimit', () => {
    it('should return 0 tokens for free plan', async () => {
      await expect(service.getMonthlyLimit('free')).resolves.toBe(0);
      await expect(service.getMonthlyLimit(undefined)).resolves.toBe(0);
    });

    it('should return 500,000 tokens for growth plan', async () => {
      await expect(service.getMonthlyLimit('growth')).resolves.toBe(500000);
    });

    it('should return 5,000,000 tokens for enterprise plan', async () => {
      await expect(service.getMonthlyLimit('enterprise')).resolves.toBe(5000000);
    });
  });

  describe('checkAndConsumeTokens', () => {
    it('should throw NotFoundException if workspace does not exist', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.checkAndConsumeTokens('nonexistent_ws', 100),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException for free workspace attempting to consume AI tokens', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_free',
          plan: 'free',
        }),
      });

      await expect(
        service.checkAndConsumeTokens('ws_free', 50),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow token consumption when within growth plan limit and under spend cap', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
        }),
      });
      aiUsageModel.aggregate.mockResolvedValue([
        { _id: null, totalPromptTokens: 80000, totalCompletionTokens: 20000, totalCost: 0.05, eventCount: 20 },
      ]);

      const result = await service.checkAndConsumeTokens('ws_growth', 500);
      expect(result.allowed).toBe(true);
      expect(result.limit).toBe(500000);
      expect(result.currentUsage).toBe(100000);
      expect(result.projectedUsage).toBe(100500);
      expect(result.remainingTokens).toBe(399500);
    });

    it('should throw ForbiddenException when growth plan limit is exceeded', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
        }),
      });
      aiUsageModel.aggregate.mockResolvedValue([
        { _id: null, totalPromptTokens: 400000, totalCompletionTokens: 99900, totalCost: 0.2, eventCount: 50 },
      ]);

      await expect(
        service.checkAndConsumeTokens('ws_growth', 200),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException when workspace monthly spend cap is reached', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
          aiSettings: {
            monthlyCapUsd: 10,
          },
        }),
      });
      aiUsageModel.aggregate.mockResolvedValue([
        { _id: null, totalPromptTokens: 10000, totalCompletionTokens: 1000, totalCost: 10.5, eventCount: 15 },
      ]);

      await expect(
        service.checkAndConsumeTokens('ws_growth', 100),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getDetailedUsage', () => {
    it('should aggregate feature and model breakdowns and return recent events and summary', async () => {
      workspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_growth',
          plan: 'growth',
        }),
      });

      aiUsageModel.aggregate
        .mockResolvedValueOnce([
          {
            _id: 'suggestions',
            promptTokens: 10000,
            completionTokens: 2000,
            totalTokens: 12000,
            estimatedCost: 0.00135,
            count: 20,
          },
          {
            _id: 'sentiment',
            promptTokens: 5000,
            completionTokens: 1000,
            totalTokens: 6000,
            estimatedCost: 0.000675,
            count: 15,
          },
        ])
        .mockResolvedValueOnce([
          {
            _id: 'gemini-1.5-flash',
            promptTokens: 15000,
            completionTokens: 3000,
            totalTokens: 18000,
            estimatedCost: 0.002025,
            count: 35,
          },
        ]);

      aiUsageModel.find = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  _id: 'evt_1',
                  feature: 'suggestions',
                  model: 'gemini-1.5-flash',
                  totalTokens: 500,
                },
              ]),
            }),
          }),
        }),
      });

      const res = await service.getDetailedUsage('ws_growth');

      expect(res.summary.totalTokens).toBe(18000);
      expect(res.summary.promptTokens).toBe(15000);
      expect(res.summary.completionTokens).toBe(3000);
      expect(res.summary.monthlyLimit).toBe(500000);
      expect(res.summary.remainingTokens).toBe(482000);
      expect(res.breakdownByFeature).toHaveLength(2);
      expect(res.breakdownByFeature[0].feature).toBe('suggestions');
      expect(res.breakdownByFeature[0].label).toBe('Suggested Replies');
      expect(res.breakdownByFeature[0].percentage).toBe(66.7);
      expect(res.breakdownByModel).toHaveLength(1);
      expect(res.recentEvents).toHaveLength(1);
    });
  });

  describe('recordUsage', () => {
    it('should calculate estimated cost and persist AI usage event', async () => {
      const mockCreatedEvent = {
        _id: 'event_123',
        workspaceId: 'ws_growth',
        feature: 'reply',
        model: 'gemini-3.5-flash-lite',
        promptTokens: 1000,
        completionTokens: 200,
        estimatedCost: 0.000135,
      };
      aiUsageModel.create.mockResolvedValue(mockCreatedEvent);

      const event = await service.recordUsage({
        workspaceId: 'ws_growth',
        feature: 'reply',
        model: 'gemini-3.5-flash-lite',
        promptTokens: 1000,
        completionTokens: 200,
      });

      expect(aiUsageModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_growth',
          feature: 'reply',
          model: 'gemini-3.5-flash-lite',
          promptTokens: 1000,
          completionTokens: 200,
          actionStatus: 'pending',
        }),
      );
      expect(event).toBe(mockCreatedEvent);
    });
  });
});
