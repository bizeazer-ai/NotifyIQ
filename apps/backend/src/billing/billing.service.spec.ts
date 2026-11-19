import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

jest.mock('@notifyiq/config', () => ({
  env: {
    STRIPE_API_KEY: 'sk_test_mock',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_mock',
    STRIPE_WEBHOOK_SECRET: 'whsec_mock',
    RAZORPAY_KEY_ID: 'rzp_test_mock',
    RAZORPAY_KEY_SECRET: 'rzp_secret_mock',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_mock',
    ENCRYPTION_KEY: '12345678901234567890123456789012',
  },
}));

import { env } from '@notifyiq/config';
import { BillingService } from './billing.service.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { AuditLog } from '../database/schemas/audit-log.schema.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { Message } from '../database/schemas/message.schema.js';
import { SubscriptionPlan } from '../database/schemas/subscription-plan.schema.js';
import { StripeClientService } from '../common/services/stripe-client.service.js';
import { BadRequestException, NotFoundException } from '@nestjs/common';

describe('BillingService', () => {
  let service: BillingService;

  const mockWorkspace = {
    _id: 'ws_123456789',
    name: 'Test Workspace',
    slug: 'test-workspace',
    plan: 'free',
    currency: 'USD',
    active: true,
    save: jest.fn().mockResolvedValue(true),
  };

  const mockWorkspaceModel = {
    findById: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
  };

  const mockAuditLogModel = {
    create: jest.fn().mockResolvedValue({}),
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: 'inv_1',
            action: 'billing.payment_succeeded',
            createdAt: new Date(),
            details: { paymentGateway: 'Stripe', amount: 49 },
          },
        ]),
      }),
    }),
  };

  const mockConversationModel = {
    find: jest.fn().mockResolvedValue([{ _id: 'conv_1' }]),
    countDocuments: jest.fn().mockResolvedValue(150),
  };

  const mockMessageModel = {
    countDocuments: jest.fn().mockResolvedValue(150),
  };

  const defaultMockPlans: Record<string, any> = {
    free: {
      planId: 'free',
      name: 'Free Starter',
      isActive: true,
      priceMonthlyInr: 0,
      priceMonthlyUsd: 0,
      priceYearlyInr: 0,
      priceYearlyUsd: 0,
      currencyPricing: {
        INR: { monthly: 0, yearly: 0 },
        USD: { monthly: 0, yearly: 0 },
        EUR: { monthly: 0, yearly: 0 },
        GBP: { monthly: 0, yearly: 0 },
        JPY: { monthly: 0, yearly: 0 },
      },
    },
    growth: {
      planId: 'growth',
      name: 'Growth',
      isActive: true,
      priceMonthlyInr: 3999,
      priceMonthlyUsd: 49,
      priceYearlyInr: 38390,
      priceYearlyUsd: 470,
      currencyPricing: {
        INR: { monthly: 3999, yearly: 38390 },
        USD: { monthly: 49, yearly: 470 },
        EUR: { monthly: 45, yearly: 432 },
        GBP: { monthly: 39, yearly: 374 },
        JPY: { monthly: 7000, yearly: 70000 },
      },
    },
    enterprise: {
      planId: 'enterprise',
      name: 'Enterprise',
      isActive: true,
      priceMonthlyInr: 14999,
      priceMonthlyUsd: 199,
      priceYearlyInr: 143990,
      priceYearlyUsd: 1910,
      currencyPricing: {
        INR: { monthly: 14999, yearly: 143990 },
        USD: { monthly: 199, yearly: 1910 },
        EUR: { monthly: 185, yearly: 1776 },
        GBP: { monthly: 159, yearly: 1526 },
        JPY: { monthly: 28000, yearly: 280000 },
      },
    },
  };

  const mockPlanModel = {
    findOne: jest.fn().mockImplementation((query: any) => ({
      exec: jest.fn().mockResolvedValue(defaultMockPlans[(query?.planId || '').toLowerCase()] || null),
    })),
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(Object.values(defaultMockPlans)),
      }),
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPlanModel.findOne.mockImplementation((query: any) => ({
      exec: jest.fn().mockResolvedValue(defaultMockPlans[(query?.planId || '').toLowerCase()] || null),
    }));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BillingService,
        StripeClientService,
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(AuditLog.name), useValue: mockAuditLogModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: getModelToken(SubscriptionPlan.name), useValue: mockPlanModel },
      ],
    }).compile();

    service = module.get<BillingService>(BillingService);
  });

  describe('createStripeCheckoutSession', () => {
    it('should throw NotFoundException if workspace does not exist', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(null);
      await expect(service.createStripeCheckoutSession('nonexistent')).rejects.toThrow(NotFoundException);
    });

    it('should return mock checkout session when MOCK_SERVICES is enabled', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById.mockResolvedValue(mockWorkspace);

      const result = await service.createStripeCheckoutSession('ws_123456789', 'growth');
      expect(result).toHaveProperty('checkoutUrl');
      expect(result).toHaveProperty('sessionId');
      expect(result.checkoutUrl).toContain('checkout.stripe.com');
    });
  });

  describe('createStripePaymentIntent', () => {
    it('should throw NotFoundException if workspace does not exist', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(null);
      await expect(service.createStripePaymentIntent('nonexistent')).rejects.toThrow(NotFoundException);
    });

    it('should return clientSecret and publishableKey in mock mode', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById.mockResolvedValue(mockWorkspace);

      const result = await service.createStripePaymentIntent('ws_123456789', 'growth');
      expect(result).toHaveProperty('clientSecret');
      expect(result).toHaveProperty('paymentIntentId');
      expect(result.amount).toBe(49);
      expect(result.currency).toBe('USD');
    });

    it('should set confirm: true and off_session: true when paymentMethodId is provided for saved card', async () => {
      delete process.env.MOCK_SERVICES;
      const originalKey = (env as any).STRIPE_API_KEY;
      (env as any).STRIPE_API_KEY = 'sk_test_fake_mock_key';

      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        paymentMethods: [
          { id: 'pm_1', stripePaymentMethodId: 'pm_card_saved_xyz' },
        ],
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const createMock = jest.fn().mockResolvedValue({
        id: 'pi_saved_offsession_1',
        client_secret: 'pi_saved_secret',
        status: 'succeeded',
      });

      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        customers: {
          create: jest.fn().mockResolvedValue({ id: 'cus_new_123' }),
        },
        paymentIntents: {
          create: createMock,
        },
      } as any);

      const result = await service.createStripePaymentIntent('ws_123456789', 'growth', 'pm_card_saved_xyz');

      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({
          payment_method: 'pm_card_saved_xyz',
          confirm: true,
          off_session: true,
        }),
      );
      expect(result.status).toBe('succeeded');
      expect(result.paymentIntentId).toBe('pi_saved_offsession_1');

      (env as any).STRIPE_API_KEY = originalKey;
    });
  });

  describe('confirmStripePaymentIntent', () => {
    it('should throw NotFoundException if workspace does not exist', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(null);
      await expect(service.confirmStripePaymentIntent('nonexistent', { paymentIntentId: 'pi_mock_123' })).rejects.toThrow(NotFoundException);
    });

    it('should activate subscription and create audit log for valid paymentIntent', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        active: false,
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const result = await service.confirmStripePaymentIntent('ws_123456789', {
        paymentIntentId: 'pi_mock_123',
        plan: 'enterprise',
      });

      expect(result.success).toBe(true);
      expect(result.plan).toBe('enterprise');
      expect(wsDoc.plan).toBe('enterprise');
      expect(wsDoc.subscriptionStatus).toBe('active');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'billing.payment_succeeded',
        }),
      );
    });

    it('should confirm PaymentIntent in requires_confirmation status and activate subscription', async () => {
      delete process.env.MOCK_SERVICES;
      const originalKey = (env as any).STRIPE_API_KEY;
      (env as any).STRIPE_API_KEY = 'sk_test_fake_mock_key';

      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        active: false,
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const retrieveMock = jest.fn().mockResolvedValue({
        id: 'pi_live_123',
        status: 'requires_confirmation',
        amount: 4900,
        currency: 'usd',
        metadata: { workspaceId: 'ws_123456789', plan: 'growth' },
        payment_method: null,
      });

      const confirmMock = jest.fn().mockResolvedValue({
        id: 'pi_live_123',
        status: 'succeeded',
        amount: 4900,
        currency: 'usd',
        metadata: { workspaceId: 'ws_123456789', plan: 'growth' },
        payment_method: null,
      });

      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        paymentIntents: {
          retrieve: retrieveMock,
          confirm: confirmMock,
        },
      } as any);

      const result = await service.confirmStripePaymentIntent('ws_123456789', {
        paymentIntentId: 'pi_live_123',
        plan: 'growth',
      });

      expect(retrieveMock).toHaveBeenCalledWith('pi_live_123', expect.any(Object));
      expect(confirmMock).toHaveBeenCalledWith('pi_live_123', expect.any(Object));
      expect(result.success).toBe(true);
      expect(wsDoc.plan).toBe('growth');
      expect(wsDoc.subscriptionStatus).toBe('active');

      (env as any).STRIPE_API_KEY = originalKey;
    });

    it('should return requiresAction when PaymentIntent status is requires_action (3DS)', async () => {
      delete process.env.MOCK_SERVICES;
      const originalKey = (env as any).STRIPE_API_KEY;
      (env as any).STRIPE_API_KEY = 'sk_test_fake_mock_key';

      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        active: false,
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const retrieveMock = jest.fn().mockResolvedValue({
        id: 'pi_live_3ds',
        status: 'requires_action',
        client_secret: 'pi_live_3ds_secret',
        amount: 4900,
        currency: 'usd',
        metadata: { workspaceId: 'ws_123456789', plan: 'growth' },
      });

      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        paymentIntents: {
          retrieve: retrieveMock,
        },
      } as any);

      const result = await service.confirmStripePaymentIntent('ws_123456789', {
        paymentIntentId: 'pi_live_3ds',
        plan: 'growth',
      });

      expect(result.success).toBe(false);
      expect(result.requiresAction).toBe(true);
      expect(result.clientSecret).toBe('pi_live_3ds_secret');
      expect(result.message).toContain('3D Secure');

      (env as any).STRIPE_API_KEY = originalKey;
    });

    it('should throw BadRequestException when PaymentIntent status is requires_payment_method', async () => {
      delete process.env.MOCK_SERVICES;
      const originalKey = (env as any).STRIPE_API_KEY;
      (env as any).STRIPE_API_KEY = 'sk_test_fake_mock_key';

      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const retrieveMock = jest.fn().mockResolvedValue({
        id: 'pi_live_declined',
        status: 'requires_payment_method',
        last_payment_error: { message: 'Your card has insufficient funds.' },
        metadata: { workspaceId: 'ws_123456789' },
      });

      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        paymentIntents: {
          retrieve: retrieveMock,
        },
      } as any);

      await expect(
        service.confirmStripePaymentIntent('ws_123456789', {
          paymentIntentId: 'pi_live_declined',
        }),
      ).rejects.toThrow('Your card has insufficient funds.');

      (env as any).STRIPE_API_KEY = originalKey;
    });

    it('should throw BadRequestException when metadata workspaceId does not match requesting workspace', async () => {
      delete process.env.MOCK_SERVICES;
      const originalKey = (env as any).STRIPE_API_KEY;
      (env as any).STRIPE_API_KEY = 'sk_test_fake_mock_key';

      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const retrieveMock = jest.fn().mockResolvedValue({
        id: 'pi_other_tenant',
        status: 'succeeded',
        metadata: { workspaceId: 'ws_attacker_workspace' },
      });

      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        paymentIntents: {
          retrieve: retrieveMock,
        },
      } as any);

      await expect(
        service.confirmStripePaymentIntent('ws_123456789', {
          paymentIntentId: 'pi_other_tenant',
        }),
      ).rejects.toThrow('Payment does not belong to this workspace');

      (env as any).STRIPE_API_KEY = originalKey;
    });
  });

  describe('createRazorpayOrder', () => {
    it('should calculate 18% GST correctly for Indian INR workspace', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById.mockResolvedValue({
        ...mockWorkspace,
        currency: 'INR',
        billingDetails: { country: 'India' },
      });

      const result = await service.createRazorpayOrder('ws_123456789', 3999);
      expect(result.currency).toBe('INR');
      expect(result.gstAmount).toBe(720); // 18% of 3999 = 719.82 -> Math.round = 720
      expect(result.amount).toBe(471900); // (3999 + 720) * 100 paise
    });
  });

  describe('handleStripeWebhook', () => {
    it('should upgrade workspace plan and record audit log on checkout.session.completed', async () => {
      mockWorkspaceModel.findById.mockResolvedValue({ ...mockWorkspace, save: jest.fn().mockResolvedValue(true) });

      await service.handleStripeWebhook('checkout.session.completed', {
        data: {
          object: {
            currency: 'usd',
            amount_paid: 4900,
            metadata: { workspaceId: 'ws_123456789', plan: 'growth' },
          },
        },
      });

      expect(mockWorkspaceModel.findById).toHaveBeenCalledWith('ws_123456789');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123456789',
          action: 'billing.payment_succeeded',
        }),
      );
    });

    it('should downgrade workspace plan to free on invoice.payment_failed', async () => {
      const workspaceToUpdate = { ...mockWorkspace, plan: 'growth', save: jest.fn().mockResolvedValue(true) };
      mockWorkspaceModel.findById.mockResolvedValue(workspaceToUpdate);

      await service.handleStripeWebhook('invoice.payment_failed', {
        data: {
          object: {
            metadata: { workspaceId: 'ws_123456789' },
          },
        },
      });

      expect(workspaceToUpdate.plan).toBe('free');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123456789',
          action: 'billing.payment_failed',
        }),
      );
    });
  });

  describe('handleRazorpayWebhook', () => {
    it('should upgrade workspace plan on payment.captured without mutating workspace currency', async () => {
      const workspaceToUpdate = {
        ...mockWorkspace,
        plan: 'free',
        currency: 'INR',
        billingDetails: { country: 'India' },
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(workspaceToUpdate);

      await service.handleRazorpayWebhook('payment.captured', {
        payment: {
          entity: {
            currency: 'INR',
            amount: 471900,
            notes: { workspaceId: 'ws_123456789' },
          },
        },
      });

      expect(workspaceToUpdate.plan).toBe('growth');
      expect(workspaceToUpdate.currency).toBe('INR');
    });
  });

  describe('calculateWholesaleUsage', () => {
    it('should calculate wholesale cost for agency sub-workspaces', async () => {
      mockWorkspaceModel.findById.mockResolvedValue({ _id: 'agency_1', name: 'Parent Agency' });
      mockWorkspaceModel.find.mockResolvedValue([{ _id: 'sub_1', name: 'Child Ws', slug: 'child' }]);
      mockConversationModel.find.mockResolvedValue([{ _id: 'conv_1' }]);
      mockMessageModel.countDocuments.mockResolvedValue(1000);

      const usage = await service.calculateWholesaleUsage('agency_1');
      expect(usage.subAccountsCount).toBe(1);
      expect(usage.usageStats.totalOutboundMessages).toBe(1000);
      expect(usage.usageStats.totalCost).toBe(2.0); // 1000 * 0.002
    });
  });

  describe('getInvoices', () => {
    it('should query audit logs scoped by workspaceId', async () => {
      const invoices = await service.getInvoices('ws_123456789');
      expect(mockAuditLogModel.find).toHaveBeenCalledWith({
        workspaceId: 'ws_123456789',
        action: { $in: ['billing.payment_succeeded', 'billing.payment_refunded'] },
      });
      expect(invoices).toHaveLength(1);
    });
  });

  describe('getBillingSettings & updateBillingSettings', () => {
    it('should get billing settings', async () => {
      mockWorkspaceModel.findById.mockResolvedValue({
        currency: 'INR',
        plan: 'growth',
        billingDetails: { companyName: 'Aadi IT Services' },
        paymentMethods: [],
      });
      const res = await service.getBillingSettings('ws_123456789');
      expect(res.currency).toBe('INR');
      expect(res.billingDetails.companyName).toBe('Aadi IT Services');
    });

    it('should update currency and billing address', async () => {
      const wsDoc: any = {
        currency: 'INR',
        billingDetails: {},
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const res = await service.updateBillingSettings('ws_123456789', {
        currency: 'USD',
        billingDetails: { companyName: 'Acme Corp', city: 'San Francisco' },
      });

      expect(res.currency).toBe('USD');
      expect(res.billingDetails.companyName).toBe('Acme Corp');
      expect(wsDoc.save).toHaveBeenCalled();
    });

    it('should manage payment methods', async () => {
      const wsDoc: any = {
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const methods = await service.addPaymentMethod('ws_123456789', {
        type: 'card',
        brand: 'Visa',
        last4: '4242',
        holderName: 'John Doe',
      });

      expect(methods).toHaveLength(1);
      expect(methods[0].isDefault).toBe(true);

      // Add second method
      await service.addPaymentMethod('ws_123456789', {
        type: 'upi',
        upiId: 'john@okhdfcbank',
        isDefault: false,
      });
      expect(wsDoc.paymentMethods).toHaveLength(2);

      // Set second as default
      await service.setDefaultPaymentMethod('ws_123456789', wsDoc.paymentMethods[1].id);
      expect(wsDoc.paymentMethods[1].isDefault).toBe(true);
      expect(wsDoc.paymentMethods[0].isDefault).toBe(false);

      // Delete method
      await service.deletePaymentMethod('ws_123456789', wsDoc.paymentMethods[0].id);
      expect(wsDoc.paymentMethods).toHaveLength(1);
    });

    it('should complete payment using saved payment method', async () => {
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        currency: 'INR',
        billingDetails: { country: 'India' },
        active: false,
        paymentMethods: [
          {
            id: 'pm_saved_1',
            type: 'card',
            brand: 'Visa',
            last4: '4242',
            isDefault: true,
          },
        ],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };

      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const result = await service.payWithMethod('ws_123456789', {
        gateway: 'razorpay',
        plan: 'growth',
        paymentMethodId: 'pm_saved_1',
      });

      expect(result.success).toBe(true);
      expect(result.amount).toBe(4719); // 3999 + 18% GST (720)
      expect(result.currency).toBe('INR');
      expect(wsDoc.plan).toBe('growth');
      expect(wsDoc.active).toBe(true);
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'billing.payment_succeeded',
        }),
      );
    });

    it('should complete payment using Stripe gateway', async () => {
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        currency: 'USD',
        billingDetails: { country: 'United States' },
        active: false,
        paymentMethods: [
          {
            id: 'pm_saved_2',
            type: 'card',
            brand: 'Mastercard',
            last4: '8888',
            isDefault: true,
          },
        ],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };

      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const result = await service.payWithMethod('ws_123456789', {
        gateway: 'stripe',
        plan: 'growth',
        paymentMethodId: 'pm_saved_2',
      });

      expect(result.success).toBe(true);
      expect(result.amount).toBe(49);
      expect(result.currency).toBe('USD');
      expect(wsDoc.plan).toBe('growth');
      expect(wsDoc.currency).toBe('USD');
    });
  });

  describe('getWorkspaceUsageMetrics', () => {
    it('should calculate Meta free tier conversations, message dispatches, and return metrics', async () => {
      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_123456789',
        plan: 'growth',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
        cancelAtPeriodEnd: false,
        currency: 'USD',
      });

      mockConversationModel.countDocuments = jest.fn().mockResolvedValue(350);
      mockMessageModel.countDocuments = jest.fn()
        .mockResolvedValueOnce(5000)
        .mockResolvedValueOnce(3200)
        .mockResolvedValueOnce(450);

      const metrics = await service.getWorkspaceUsageMetrics('ws_123456789');

      expect(metrics.metaFreeTier.freeTierLimit).toBe(1000);
      expect(metrics.metaFreeTier.usedConversations).toBe(350);
      expect(metrics.metaFreeTier.usedFreeConversations).toBe(350);
      expect(metrics.metaFreeTier.remainingFreeConversations).toBe(650);
      expect(metrics.metaFreeTier.paidConversations).toBe(0);
      expect(metrics.metaFreeTier.percentUsed).toBe(35);

      expect(metrics.messaging.totalOutbound).toBe(5000);
      expect(metrics.messaging.totalInbound).toBe(3200);
      expect(metrics.messaging.templateMessages).toBe(450);
      expect(metrics.messaging.totalMessages).toBe(8200);
      expect(metrics.messaging.accruedWholesaleCost).toBe(10);
      expect(metrics.subscription.plan).toBe('growth');
    });

    it('should correctly calculate paid conversations when service conversations exceed 1,000', async () => {
      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_123456789',
        plan: 'enterprise',
        subscriptionStatus: 'active',
        currency: 'USD',
      });

      mockConversationModel.countDocuments = jest.fn().mockResolvedValue(1450);
      mockMessageModel.countDocuments = jest.fn().mockResolvedValue(1000);

      const metrics = await service.getWorkspaceUsageMetrics('ws_123456789');

      expect(metrics.metaFreeTier.usedConversations).toBe(1450);
      expect(metrics.metaFreeTier.usedFreeConversations).toBe(1000);
      expect(metrics.metaFreeTier.remainingFreeConversations).toBe(0);
      expect(metrics.metaFreeTier.paidConversations).toBe(450);
      expect(metrics.metaFreeTier.percentUsed).toBe(100);
    });
  });

  describe('verifyRazorpayPayment', () => {
    it('should verify payment and activate workspace subscription', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const result = await service.verifyRazorpayPayment('ws_123456789', {
        razorpay_order_id: 'order_test_123',
        razorpay_payment_id: 'pay_test_456',
        razorpay_signature: 'sig_test_789',
        plan: 'growth',
      });

      expect(result.success).toBe(true);
      expect(result.transactionId).toBe('pay_test_456');
      expect(result.currency).toBe('INR');
      expect(wsDoc.plan).toBe('growth');
      expect(wsDoc.subscriptionStatus).toBe('active');
      expect(mockAuditLogModel.create).toHaveBeenCalled();
    });
  });

  describe('verifyStripeSession', () => {
    it('should verify session and upgrade workspace', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'free',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const result = await service.verifyStripeSession('ws_123456789', 'cs_mock_123');

      expect(result.success).toBe(true);
      expect(result.plan).toBe('growth');
      expect(wsDoc.plan).toBe('growth');
      expect(wsDoc.subscriptionStatus).toBe('active');
    });
  });

  describe('cancelSubscription', () => {
    it('should mark subscription to cancel at period end', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        plan: 'growth',
        subscriptionStatus: 'active',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const result = await service.cancelSubscription('ws_123456789', 'Testing cancellation');

      expect(result.success).toBe(true);
      expect(result.cancelAtPeriodEnd).toBe(true);
      expect(wsDoc.cancelAtPeriodEnd).toBe(true);
      expect(wsDoc.subscriptionStatus).toBe('canceling');
    });
  });

  describe('getInvoiceById', () => {
    it('should return itemized invoice details with seller information', async () => {
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Acme Corp',
        currency: 'INR',
        billingDetails: {
          companyName: 'Acme Technologies',
          taxId: '07AAAAA1111A1Z1',
        },
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue({
        _id: '60c72b2f9b1d8b2bad000001',
        action: 'billing.payment_succeeded',
        createdAt: new Date(),
        details: {
          invoiceNumber: 'INV-2026-123456',
          totalAmount: 4719,
          baseAmount: 3999,
          gstAmount: 720,
          currency: 'INR',
          plan: 'growth',
        },
      });

      const invoice = await service.getInvoiceById('ws_123456789', 'INV-2026-123456');

      expect(invoice.invoiceNumber).toBe('INV-2026-123456');
      expect(invoice.seller.legalName).toBe('Aadi IT Services LLP');
      expect(invoice.seller.hsnCode).toBe('998314');
      expect(invoice.buyer.companyName).toBe('Acme Technologies');
      expect(invoice.totalAmount).toBe(4719);
    });
  });

  describe('Stripe SetupIntent & Tokenization Lifecycle', () => {
    it('should initialize a Stripe SetupIntent in mock mode', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(mockWorkspace);

      const res = await service.createStripeSetupIntent('ws_123456789', true);

      expect(res.setupIntentId).toMatch(/^seti_mock_/);
      expect(res.clientSecret).toMatch(/^seti_mock_secret_/);
      expect(res.publishableKey).toBe('pk_test_mock');
      expect(res.isDefault).toBe(true);
    });

    it('should confirm Stripe SetupIntent, save tokenized card, and audit log without duplicates', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue(null);
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Test Workspace',
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const res = await service.confirmStripeSetupIntent('ws_123456789', {
        setupIntentId: 'seti_mock_999',
        isDefault: true,
      });

      expect(res.success).toBe(true);
      expect(res.paymentMethod.gateway).toBe('stripe');
      expect(res.paymentMethod.tokenStatus).toBe('active');
      expect(res.paymentMethods).toHaveLength(1);
      expect(wsDoc.paymentMethods[0].stripeSetupIntentId).toBe('seti_mock_999');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'billing.payment_method_added',
          details: expect.objectContaining({ paymentGateway: 'Stripe', setupIntentId: 'seti_mock_999' }),
        }),
      );
    });
  });

  describe('Razorpay Tokenization, Prefill Fallback & Prepare Checkout', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it('should validate UPI VPA format and reject malformed VPAs', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue({
        _id: 'ws_123456789',
        paymentMethods: [],
        save: jest.fn(),
      });

      await expect(
        service.tokenizeRazorpayMethod('ws_123456789', {
          method: 'upi',
          upiId: 'invalid-vpa-no-at',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should initiate ₹1 verification order for card tokenization adhering to PCI-DSS and RBI CoFT', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Acme India Pvt Ltd',
        razorpayCustomerId: 'cust_existing_001',
        billingDetails: { companyName: 'Acme India Pvt Ltd', billingEmail: 'fin@acme.in', phone: '+919876543210' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const tokRes = await service.tokenizeRazorpayMethod('ws_123456789', {
        method: 'card',
        holderName: 'Rohan Sharma',
        isDefault: true,
      });

      expect(tokRes.success).toBe(true);
      expect(tokRes.status).toBe('requires_authorization');
      expect(tokRes.amount).toBe(100);
      expect(tokRes.currency).toBe('INR');
      expect(tokRes.orderId).toBeTruthy();

      // Verify checkout preparation in mock mode calculates 18% GST and does not return raw/decrypted PAN
      const prep = await service.prepareRazorpayPayment('ws_123456789', {
        plan: 'growth',
      });

      expect(prep.baseAmount).toBe(3999);
      expect(prep.gstAmount).toBe(720);
      expect(prep.amount).toBe(471900);
      expect(prep.prefillCard).toBeNull();
    });

    it('should create ₹1 auth verification order and verify token in mock mode', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Test Workspace',
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const orderRes = await service.tokenizeRazorpayMethod('ws_123456789', {
        method: 'card',
        cardNumber: '4111111111111111',
        expiryMonth: '12',
        expiryYear: '30',
        authorizeViaOrder: true,
      });

      expect(orderRes.status).toBe('requires_authorization');
      expect(orderRes.amount).toBe(100);
      expect(orderRes.orderId).toMatch(/^order_tok_mock_/);

      const verifyRes = await service.verifyRazorpayTokenOrder('ws_123456789', {
        razorpay_order_id: orderRes.orderId,
        razorpay_payment_id: 'pay_tok_mock_1',
        razorpay_signature: 'sig_mock',
        isDefault: true,
      });

      expect(verifyRes.success).toBe(true);
      expect(verifyRes.refunded).toBe(true);
      expect(verifyRes.paymentMethods).toHaveLength(1);
      expect(verifyRes.paymentMethods[0].tokenStatus).toBe('active');
    });
  });

  describe('Webhook Lifecycle: Payment Methods & Payments', () => {
    it('should handle Stripe setup_intent.succeeded webhook and persist PaymentMethod', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue(null);
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Test Workspace',
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      await service.handleStripeWebhook('setup_intent.succeeded', {
        id: 'evt_seti_1',
        data: {
          object: {
            id: 'seti_123',
            customer: 'cus_stripe_1',
            metadata: { workspaceId: 'ws_123456789', isDefault: 'true' },
            payment_method: {
              id: 'pm_stripe_999',
              card: { brand: 'mastercard', last4: '8888', exp_month: 8, exp_year: 2029 },
              billing_details: { name: 'Jane Doe' },
            },
          },
        },
      });

      expect(wsDoc.paymentMethods).toHaveLength(1);
      expect(wsDoc.paymentMethods[0].stripePaymentMethodId).toBe('pm_stripe_999');
      expect(wsDoc.paymentMethods[0].brand).toBe('Mastercard');
      expect(wsDoc.paymentMethods[0].last4).toBe('8888');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'billing.payment_method_added' }),
      );
    });

    it('should detach Stripe payment method via payment_method.detached looked up by stripePaymentMethodId', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue(null);
      const wsDoc: any = {
        _id: 'ws_123456789',
        paymentMethods: [
          { id: 'pm_stripe_detach_1', stripePaymentMethodId: 'pm_stripe_detach_1', isDefault: true },
        ],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(null);
      mockWorkspaceModel.findOne = jest.fn().mockResolvedValue(wsDoc);

      await service.handleStripeWebhook('payment_method.detached', {
        id: 'evt_detach_1',
        data: { object: { id: 'pm_stripe_detach_1' } },
      });

      expect(wsDoc.paymentMethods).toHaveLength(0);
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'billing.payment_method_removed' }),
      );
    });

    it('should process Razorpay token.confirmed webhook and store tokenized card', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue(null);
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Test Workspace',
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      await service.handleRazorpayWebhook(
        'token.confirmed',
        {
          token: {
            entity: {
              id: 'tok_rzp_live_1',
              customer_id: 'cust_rzp_1',
              method: 'card',
              card: { network: 'Visa', last4: '1111', expiry_month: '05', expiry_year: '2030', name: 'Aadi' },
              notes: { workspaceId: 'ws_123456789', isDefault: 'true' },
            },
          },
        },
        'evt_rzp_tok_1',
      );

      expect(wsDoc.paymentMethods).toHaveLength(1);
      expect(wsDoc.paymentMethods[0].razorpayTokenId).toBe('tok_rzp_live_1');
      expect(wsDoc.paymentMethods[0].tokenStatus).toBe('active');
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'billing.payment_method_added' }),
      );
    });

    it('should NOT upgrade workspace plan when payment.captured has notes.purpose === tokenize_card', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockAuditLogModel.findOne = jest.fn().mockResolvedValue(null);
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Test Workspace',
        plan: 'free',
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      await service.handleRazorpayWebhook(
        'payment.captured',
        {
          payment: {
            entity: {
              id: 'pay_rupee_verify_1',
              amount: 100,
              method: 'card',
              token_id: 'tok_rupee_1',
              card: { network: 'RuPay', last4: '9012', expiry_month: '10', expiry_year: '2029' },
              notes: { workspaceId: 'ws_123456789', purpose: 'tokenize_card' },
            },
          },
        },
        'evt_rzp_rupee_1',
      );

      // Plan must stay free for ₹1 tokenization verification
      expect(wsDoc.plan).toBe('free');
      expect(wsDoc.paymentMethods).toHaveLength(1);
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'billing.payment_method_added' }),
      );
    });

    it('should reject plan price tampering in verifyRazorpayPayment when payment amount does not match plan price', async () => {
      delete process.env.MOCK_SERVICES;
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Target Tenant',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const crypto = require('crypto');
      const sig = crypto
        .createHmac('sha256', 'rzp_secret_mock')
        .update('order_123|pay_123')
        .digest('hex');

      jest.spyOn(service, 'getRazorpayClient').mockReturnValue({
        payments: {
          fetch: jest.fn().mockResolvedValue({
            id: 'pay_123',
            order_id: 'order_123',
            status: 'captured',
            amount: 10000, // ₹100 in paise
            notes: { purpose: 'subscription_payment', workspaceId: 'ws_123456789' },
          }),
        },
      } as any);

      await expect(
        service.verifyRazorpayPayment('ws_123456789', {
          razorpay_order_id: 'order_123',
          razorpay_payment_id: 'pay_123',
          razorpay_signature: sig,
          plan: 'enterprise',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject payment verification if order purpose is tokenize_card', async () => {
      delete process.env.MOCK_SERVICES;
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Target Tenant',
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const crypto = require('crypto');
      const sig = crypto
        .createHmac('sha256', 'rzp_secret_mock')
        .update('order_tok_1|pay_tok_1')
        .digest('hex');

      jest.spyOn(service, 'getRazorpayClient').mockReturnValue({
        payments: {
          fetch: jest.fn().mockResolvedValue({
            id: 'pay_tok_1',
            order_id: 'order_tok_1',
            status: 'captured',
            amount: 471900,
            notes: { purpose: 'tokenize_card', workspaceId: 'ws_123456789' },
          }),
        },
      } as any);

      await expect(
        service.verifyRazorpayPayment('ws_123456789', {
          razorpay_order_id: 'order_tok_1',
          razorpay_payment_id: 'pay_tok_1',
          razorpay_signature: sig,
          plan: 'growth',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('calculateSubscriptionPeriod & Downgrade Protection', () => {
    it('should throw BadRequestException on attempt to downgrade active enterprise to growth', async () => {
      const wsDoc: any = {
        _id: 'ws_123',
        plan: 'enterprise',
        subscriptionStatus: 'active',
        currentPeriodEnd: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      await expect(
        service.calculateSubscriptionPeriod('ws_123', 'growth'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should append 30 days to existing expiration on same-tier renewal without wiping remaining days', async () => {
      const existingEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const wsDoc: any = {
        _id: 'ws_123',
        plan: 'growth',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
        currentPeriodEnd: existingEnd,
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const res = await service.calculateSubscriptionPeriod('ws_123', 'growth');
      expect(res.isExtension).toBe(true);
      expect(res.isUpgrade).toBe(false);
      expect(res.bonusDays).toBe(0);
      const expectedEndMs = existingEnd.getTime() + 30 * 24 * 60 * 60 * 1000;
      expect(Math.abs(res.periodEnd.getTime() - expectedEndMs)).toBeLessThan(1000);
    });

    it('should upgrade immediately and calculate prorated bonus days on tier upgrade', async () => {
      const remainingDays = 20;
      const existingEnd = new Date(Date.now() + remainingDays * 24 * 60 * 60 * 1000);
      const wsDoc: any = {
        _id: 'ws_123',
        plan: 'growth',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        currentPeriodEnd: existingEnd,
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const res = await service.calculateSubscriptionPeriod('ws_123', 'enterprise');
      expect(res.isUpgrade).toBe(true);
      expect(res.isExtension).toBe(false);
      expect(res.bonusDays).toBe(5);
    });

    it('should activate fresh 30-day period for first-time or expired subscription', async () => {
      const wsDoc: any = {
        _id: 'ws_123',
        plan: 'free',
        subscriptionStatus: 'active',
        currentPeriodEnd: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000), // expired
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const res = await service.calculateSubscriptionPeriod('ws_123', 'growth');
      expect(res.isExtension).toBe(false);
      expect(res.bonusDays).toBe(0);
      const diffDays = Math.round((res.periodEnd.getTime() - res.periodStart.getTime()) / (24 * 60 * 60 * 1000));
      expect(diffDays).toBe(30);
    });
  });

  describe('Ticket A4: Dedicated Invoice Entity & Sequential Numbering (GST Rule 46)', () => {
    it('should generate consecutive sequential invoice numbers atomically (INV-YYYY-XXXXX)', async () => {
      const mockCounterModel: any = {
        findOneAndUpdate: jest
          .fn()
          .mockResolvedValueOnce({ year: 2026, seq: 1 })
          .mockResolvedValueOnce({ year: 2026, seq: 2 })
          .mockResolvedValueOnce({ year: 2026, seq: 142 }),
      };

      (service as any).invoiceCounterModel = mockCounterModel;

      const inv1 = await service.generateSequentialInvoiceNumber(2026);
      const inv2 = await service.generateSequentialInvoiceNumber(2026);
      const inv142 = await service.generateSequentialInvoiceNumber(2026);

      expect(inv1).toBe('INV-2026-00001');
      expect(inv2).toBe('INV-2026-00002');
      expect(inv142).toBe('INV-2026-00142');
      expect(mockCounterModel.findOneAndUpdate).toHaveBeenCalledWith(
        { year: 2026 },
        { $inc: { seq: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    });

    it('should persist dedicated Invoice document with full statutory GST details', async () => {
      const mockCounterModel: any = {
        findOneAndUpdate: jest.fn().mockResolvedValue({ year: 2026, seq: 5 }),
      };
      const mockInvoiceModel: any = {
        findOne: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation((doc) => Promise.resolve({ ...doc, _id: 'inv_doc_123' })),
      };

      (service as any).invoiceCounterModel = mockCounterModel;
      (service as any).invoiceModel = mockInvoiceModel;

      const wsDoc: any = {
        _id: 'ws_haryana',
        name: 'Haryana Client',
        billingDetails: {
          companyName: 'Haryana Logistics Pvt Ltd',
          taxId: '06AAAAA0000A1Z5',
          state: 'Haryana',
          country: 'India',
        },
      };

      const result = await service.createDedicatedInvoice({
        workspaceId: 'ws_haryana',
        workspace: wsDoc,
        plan: 'growth',
        billingPeriodStart: new Date('2026-01-01'),
        billingPeriodEnd: new Date('2026-01-31'),
        currency: 'INR',
        baseAmount: 3999,
        totalAmount: 4719,
        paymentGateway: 'razorpay',
        paymentId: 'pay_rzp_123456',
      });

      expect(result.invoiceNumber).toBe('INV-2026-00005');
      expect(mockInvoiceModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_haryana',
          invoiceNumber: 'INV-2026-00005',
          plan: 'growth',
          currency: 'INR',
          baseAmount: 3999,
          totalAmount: 4719,
          gstRate: '18%',
          cgstAmount: 360, // 720 / 2 for intra-state Haryana
          sgstAmount: 360,
          paymentGateway: 'razorpay',
          paymentId: 'pay_rzp_123456',
          status: 'paid',
        }),
      );
    });

    it('should retrieve invoices from dedicated Invoice collection when available', async () => {
      const mockInvoiceList = [
        {
          _id: 'inv_1',
          invoiceNumber: 'INV-2026-00001',
          totalAmount: 4719,
          createdAt: new Date(),
        },
      ];

      const mockInvoiceModel: any = {
        find: jest.fn().mockReturnValue({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue(mockInvoiceList),
            }),
          }),
        }),
      };

      (service as any).invoiceModel = mockInvoiceModel;

      const invoices = await service.getInvoices('ws_123');
      expect(mockInvoiceModel.find).toHaveBeenCalledWith({ workspaceId: 'ws_123' });
      expect(invoices).toEqual(mockInvoiceList);
    });
  });

  describe('Ticket B5: Coupon Validation & Statutory Tax Calculation (Section 15(3)(a) CGST Act)', () => {
    it('should successfully validate an active percentage coupon', async () => {
      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'SAVE20',
          isActive: true,
          expiresAt: null,
          redemptionCount: 5,
          maxRedemptions: 100,
          discountType: 'percentage',
          discountAmount: 20,
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      const result = await service.validateCoupon('save20', 'growth', 'INR');
      expect(result.valid).toBe(true);
      expect(result.code).toBe('SAVE20');
      expect(result.discountType).toBe('percentage');
      expect(result.discountAmount).toBe(20);
      expect(result.message).toContain('20% off');
    });

    it('should reject coupon with currency mismatch for fixed discount', async () => {
      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'INR500',
          isActive: true,
          expiresAt: null,
          redemptionCount: 0,
          maxRedemptions: 50,
          discountType: 'fixed',
          discountAmount: 500,
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      await expect(service.validateCoupon('INR500', 'growth', 'USD')).rejects.toThrow(BadRequestException);
    });

    it('should reject expired coupon', async () => {
      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'EXPIRED10',
          isActive: true,
          expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000), // expired yesterday
          redemptionCount: 1,
          maxRedemptions: 100,
          discountType: 'percentage',
          discountAmount: 10,
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      await expect(service.validateCoupon('EXPIRED10', 'growth', 'INR')).rejects.toThrow(BadRequestException);
    });

    it('should reject coupon that reached max redemptions limit', async () => {
      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'EXHAUSTED',
          isActive: true,
          expiresAt: null,
          redemptionCount: 50,
          maxRedemptions: 50,
          discountType: 'percentage',
          discountAmount: 15,
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      await expect(service.validateCoupon('EXHAUSTED', 'growth', 'INR')).rejects.toThrow(BadRequestException);
    });

    it('should reject disabled coupon', async () => {
      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'DISABLED',
          isActive: false,
          expiresAt: null,
          redemptionCount: 0,
          maxRedemptions: 50,
          discountType: 'percentage',
          discountAmount: 10,
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      await expect(service.validateCoupon('DISABLED', 'growth', 'INR')).rejects.toThrow(BadRequestException);
    });

    it('should calculate 18% GST strictly on taxable base AFTER coupon discount (Section 15(3)(a) CGST Act)', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc: any = {
        _id: 'ws_123456789',
        name: 'Acme India Pvt Ltd',
        currency: 'INR',
        billingDetails: { companyName: 'Acme India', billingEmail: 'billing@acme.in' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById = jest.fn().mockResolvedValue(wsDoc);

      const mockCouponModel: any = {
        findOne: jest.fn().mockResolvedValue({
          code: 'SAVE10',
          isActive: true,
          expiresAt: null,
          redemptionCount: 0,
          maxRedemptions: 100,
          discountType: 'percentage',
          discountAmount: 10, // 10% off ₹3,999 = ₹399.90
          currency: 'INR',
        }),
      };
      (service as any).couponModel = mockCouponModel;

      const orderPrep = await service.prepareRazorpayPayment('ws_123456789', {
        plan: 'growth',
        couponCode: 'SAVE10',
      });

      // Growth plan: base = 3999
      // Discount 10% = 399.90
      // Taxable base = 3999 - 399.90 = 3599.10
      // GST 18% on 3599.10 = 647.838 -> Math.round(3599.10 * 0.18) = 648
      // Total amount INR = 3599.10 + 648 = 4247.10 -> totalPaise = 424710
      expect(orderPrep.baseAmount).toBe(3999);
      expect(orderPrep.discountAmount).toBe(399.9);
      expect(orderPrep.taxableBase).toBe(3599.1);
      expect(orderPrep.gstAmount).toBe(648);
      expect(orderPrep.amount).toBe(424710);
      expect(orderPrep.couponCode).toBe('SAVE10');
    });

    it('should atomically increment coupon redemption count on redeemCoupon', async () => {
      const mockCouponModel: any = {
        findOneAndUpdate: jest.fn().mockResolvedValue({
          code: 'PROMO2026',
          redemptionCount: 12,
          maxRedemptions: 100,
        }),
      };
      (service as any).couponModel = mockCouponModel;

      const redeemRes = await service.redeemCoupon('promo2026', 'pay_rzp_mock_123');
      expect(redeemRes.success).toBe(true);
      expect(mockCouponModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'PROMO2026',
          isActive: true,
        }),
        { $inc: { redemptionCount: 1 } },
        { new: true },
      );
    });
  });

  describe('Sprint 2 (Ticket C3): Multi-Currency Authority, Zero-Fallback Pricing & GST Jurisdiction', () => {
    it('should strictly resolve admin-configured EUR and JPY prices from DB without fallbacks', async () => {
      const eur = await service.resolvePlanPrice('growth', 'EUR', 'monthly');
      expect(eur.amount).toBe(45);
      expect(eur.currency).toBe('EUR');

      const jpy = await service.resolvePlanPrice('enterprise', 'JPY', 'monthly');
      expect(jpy.amount).toBe(28000);
      expect(jpy.currency).toBe('JPY');
    });

    it('should throw BadRequestException if Admin has NOT configured pricing for workspace currency (ZERO silent fallback)', async () => {
      await expect(service.resolvePlanPrice('growth', 'AUD', 'monthly')).rejects.toThrow(
        /not configured for currency 'AUD'/,
      );
    });

    it('should throw NotFoundException if plan does not exist and BadRequestException if inactive', async () => {
      await expect(service.resolvePlanPrice('nonexistent_tier', 'USD')).rejects.toThrow(NotFoundException);

      mockPlanModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          planId: 'retired',
          name: 'Retired',
          isActive: false,
          currencyPricing: { USD: { monthly: 20, yearly: 200 } },
        }),
      });
      await expect(service.resolvePlanPrice('retired', 'USD')).rejects.toThrow(/inactive/);
    });

    it('should preserve EUR workspace currency on Stripe PaymentIntent (never force USD) and apply 0% GST for non-India country', async () => {
      process.env.MOCK_SERVICES = 'false';
      const createIntentMock = jest.fn().mockResolvedValue({
        id: 'pi_eur_test',
        client_secret: 'pi_eur_secret',
        status: 'requires_payment_method',
      });
      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        customers: { create: jest.fn().mockResolvedValue({ id: 'cus_eur_1' }) },
        paymentIntents: { create: createIntentMock },
      } as any);

      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_eur',
        name: 'Berlin GmbH',
        plan: 'free',
        currency: 'EUR',
        stripeCustomerId: 'cus_eur_1',
        billingDetails: { country: 'Germany', companyName: 'Berlin GmbH' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      });

      const res = await service.createStripePaymentIntent('ws_eur', 'growth');

      expect(res.currency).toBe('EUR');
      expect(res.amount).toBe(45);
      expect(res.gstAmount).toBe(0);
      expect(createIntentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 4500, // 45 EUR in minor units
          currency: 'eur',
        }),
      );
    });

    it('should handle zero-decimal currencies (JPY) correctly in Stripe PaymentIntent (no * 100 scaling)', async () => {
      process.env.MOCK_SERVICES = 'false';
      const createIntentMock = jest.fn().mockResolvedValue({
        id: 'pi_jpy_test',
        client_secret: 'pi_jpy_secret',
        status: 'requires_payment_method',
      });
      jest.spyOn(service, 'createStripeClient').mockReturnValue({
        customers: { create: jest.fn().mockResolvedValue({ id: 'cus_jpy_1' }) },
        paymentIntents: { create: createIntentMock },
      } as any);

      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_jpy',
        name: 'Tokyo KK',
        plan: 'free',
        currency: 'JPY',
        stripeCustomerId: 'cus_jpy_1',
        billingDetails: { country: 'Japan', companyName: 'Tokyo KK' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      });

      const res = await service.createStripePaymentIntent('ws_jpy', 'growth');

      expect(res.currency).toBe('JPY');
      expect(res.amount).toBe(7000);
      expect(createIntentMock).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: 7000, // Zero-decimal JPY MUST NOT be multiplied by 100
          currency: 'jpy',
        }),
      );
    });

    it('should apply 18% Indian GST on Stripe checkout when buyer jurisdiction is India (driven by country, not gateway)', async () => {
      process.env.MOCK_SERVICES = 'true';
      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_india_stripe',
        name: 'Delhi Tech Pvt Ltd',
        plan: 'free',
        currency: 'INR',
        billingDetails: { country: 'India', state: 'Delhi', companyName: 'Delhi Tech Pvt Ltd' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      });

      const res = await service.createStripePaymentIntent('ws_india_stripe', 'growth');

      expect(res.currency).toBe('INR');
      expect(res.baseAmount).toBe(3999);
      expect(res.gstAmount).toBe(720);
      expect(res.amount).toBe(4719);
    });

    it('should apply 0% Export GST and preserve USD currency on Razorpay checkout when buyer is outside India', async () => {
      process.env.MOCK_SERVICES = 'true';
      const wsDoc = {
        _id: 'ws_us_rzp',
        name: 'Acme US LLC',
        plan: 'free',
        currency: 'USD',
        billingDetails: { country: 'United States', companyName: 'Acme US LLC' },
        paymentMethods: [],
        save: jest.fn().mockResolvedValue(true),
      };
      mockWorkspaceModel.findById.mockResolvedValue(wsDoc);

      const res = await service.prepareRazorpayPayment('ws_us_rzp', { plan: 'growth' });

      expect(res.currency).toBe('USD');
      expect(res.baseAmount).toBe(49);
      expect(res.gstAmount).toBe(0);
      expect(res.amount).toBe(4900);
      expect(wsDoc.currency).toBe('USD');
    });
  });
});
