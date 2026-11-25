import { Test, TestingModule } from '@nestjs/testing';

jest.mock('@notifyiq/config', () => ({
  env: {
    STRIPE_API_KEY: 'sk_test_mock',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_mock',
    STRIPE_WEBHOOK_SECRET: 'whsec_mock',
    RAZORPAY_KEY_ID: 'rzp_test_mock',
    RAZORPAY_KEY_SECRET: 'rzp_secret_mock',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_mock',
  },
}));

import { BillingController } from './billing.controller.js';
import { BillingService } from './billing.service.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import { UnauthorizedException, BadRequestException } from '@nestjs/common';
import crypto from 'crypto';

describe('BillingController', () => {
  let controller: BillingController;
  let service: jest.Mocked<BillingService>;

  const mockBillingService = {
    createStripeCheckoutSession: jest.fn(),
    createRazorpayOrder: jest.fn(),
    handleRazorpayWebhook: jest.fn(),
    handleStripeWebhook: jest.fn(),
    calculateWholesaleUsage: jest.fn(),
    getInvoices: jest.fn(),
    verifyRazorpayPayment: jest.fn(),
    verifyStripeSession: jest.fn(),
    cancelSubscription: jest.fn(),
    getInvoiceById: jest.fn(),
    createStripePaymentIntent: jest.fn(),
    confirmStripePaymentIntent: jest.fn(),
    createStripeSetupIntent: jest.fn(),
    confirmStripeSetupIntent: jest.fn(),
    tokenizeRazorpayMethod: jest.fn(),
    verifyRazorpayTokenOrder: jest.fn(),
    prepareRazorpayPayment: jest.fn(),
    getBillingSettings: jest.fn(),
    updateBillingSettings: jest.fn(),
    addPaymentMethod: jest.fn(),
    deletePaymentMethod: jest.fn(),
    setDefaultPaymentMethod: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BillingController],
      providers: [{ provide: BillingService, useValue: mockBillingService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceRolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<BillingController>(BillingController);
    service = module.get(BillingService);
  });

  describe('createStripeCheckout', () => {
    it('should initialize stripe checkout session', async () => {
      const mockSession = { checkoutUrl: 'https://checkout.stripe.com/pay', sessionId: 'cs_123' };
      service.createStripeCheckoutSession.mockResolvedValue(mockSession);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.createStripeCheckout(req, { plan: 'growth' });

      expect(service.createStripeCheckoutSession).toHaveBeenCalledWith('ws_123', 'growth');
      expect(res.data).toEqual(mockSession);
    });
  });

  describe('getPublicKeys', () => {
    it('should return publishable keys for Stripe and Razorpay', async () => {
      const res = await controller.getPublicKeys();
      expect(res.data).toHaveProperty('stripePublishableKey');
      expect(res.data).toHaveProperty('razorpayKeyId');
    });
  });

  describe('createStripePaymentIntent', () => {
    it('should call service.createStripePaymentIntent and return intent data', async () => {
      const mockIntent = {
        clientSecret: 'pi_123_secret',
        paymentIntentId: 'pi_123',
        publishableKey: 'pk_test_123',
        amount: 49,
        currency: 'USD',
        plan: 'growth',
      };
      mockBillingService.createStripePaymentIntent = jest.fn().mockResolvedValue(mockIntent);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.createStripePaymentIntent(req, { plan: 'growth' });

      expect(mockBillingService.createStripePaymentIntent).toHaveBeenCalledWith(
        'ws_123',
        'growth',
        undefined,
        undefined,
        undefined,
      );
      expect(res.data).toEqual(mockIntent);
    });
  });

  describe('confirmStripePayment', () => {
    it('should call service.confirmStripePaymentIntent and return result', async () => {
      const mockResult = {
        success: true,
        transactionId: 'pi_123',
        invoiceNumber: 'INV-2026-001',
        plan: 'growth',
        amount: 49,
        currency: 'USD',
        message: 'Success',
      };
      mockBillingService.confirmStripePaymentIntent = jest.fn().mockResolvedValue(mockResult);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.confirmStripePayment(req, { paymentIntentId: 'pi_123', plan: 'growth' });

      expect(mockBillingService.confirmStripePaymentIntent).toHaveBeenCalledWith('ws_123', {
        paymentIntentId: 'pi_123',
        plan: 'growth',
      });
      expect(res.data).toEqual(mockResult);
    });
  });

  describe('createRazorpayOrder', () => {
    it('should initialize razorpay order passing amount and plan through without hardcoded fallback', async () => {
      const mockOrder = { orderId: 'order_123', amount: 471900, currency: 'INR', keyId: 'key_123', gstAmount: 720 };
      service.createRazorpayOrder.mockResolvedValue(mockOrder);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.createRazorpayOrder(req, { amount: 3999, plan: 'growth' });

      expect(service.createRazorpayOrder).toHaveBeenCalledWith('ws_123', 3999, 'growth');
      expect(res.data).toEqual(mockOrder);
    });

    it('should forward undefined amount to let service resolve plan price from DB', async () => {
      const mockOrder = { orderId: 'order_eur_1', amount: 4500, currency: 'EUR', keyId: 'key_123', gstAmount: 0 };
      service.createRazorpayOrder.mockResolvedValue(mockOrder);

      const req = { workspaceId: 'ws_eur' } as any;
      const res = await controller.createRazorpayOrder(req, { plan: 'growth' });

      expect(service.createRazorpayOrder).toHaveBeenCalledWith('ws_eur', undefined, 'growth');
      expect(res.data).toEqual(mockOrder);
    });
  });


  describe('createStripeSetupIntent & confirmStripeSetupIntent', () => {
    it('should create Stripe SetupIntent via service', async () => {
      const mockSetup = {
        setupIntentId: 'seti_123',
        clientSecret: 'seti_123_secret',
        publishableKey: 'pk_test_mock',
        customerId: 'cus_123',
        isDefault: true,
      };
      service.createStripeSetupIntent.mockResolvedValue(mockSetup);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.createStripeSetupIntent(req, { isDefault: true });

      expect(service.createStripeSetupIntent).toHaveBeenCalledWith('ws_123', true);
      expect(res.data).toEqual(mockSetup);
    });

    it('should confirm Stripe SetupIntent via service', async () => {
      const mockConfirm = {
        success: true,
        paymentMethod: { id: 'pm_123' },
        paymentMethods: [{ id: 'pm_123' }],
        message: 'Card saved',
      };
      service.confirmStripeSetupIntent.mockResolvedValue(mockConfirm);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.confirmStripeSetupIntent(req, { setupIntentId: 'seti_123', isDefault: true });

      expect(service.confirmStripeSetupIntent).toHaveBeenCalledWith('ws_123', {
        setupIntentId: 'seti_123',
        isDefault: true,
      });
      expect(res.data).toEqual(mockConfirm);
    });
  });

  describe('Razorpay tokenization & prepare-payment routes', () => {
    it('should tokenize Razorpay method via service', async () => {
      const mockRes = { success: true, status: 'active', message: 'Saved' };
      service.tokenizeRazorpayMethod.mockResolvedValue(mockRes);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { method: 'upi' as const, upiId: 'user@okhdfcbank' };
      const res = await controller.tokenizeRazorpayMethod(req, dto);

      expect(service.tokenizeRazorpayMethod).toHaveBeenCalledWith('ws_123', dto);
      expect(res.data).toEqual(mockRes);
    });

    it('should verify ₹1 Razorpay tokenization order via service', async () => {
      const mockRes = { success: true, refunded: true, paymentMethod: {}, paymentMethods: [], message: 'Refunded' };
      service.verifyRazorpayTokenOrder.mockResolvedValue(mockRes);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { razorpay_order_id: 'ord_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig_1' };
      const res = await controller.verifyRazorpayTokenOrder(req, dto);

      expect(service.verifyRazorpayTokenOrder).toHaveBeenCalledWith('ws_123', dto);
      expect(res.data).toEqual(mockRes);
    });

    it('should prepare Razorpay checkout order and prefill via service', async () => {
      const mockPrep = { orderId: 'ord_prep_1', amount: 471900, currency: 'INR', message: 'Prepared' } as any;
      service.prepareRazorpayPayment.mockResolvedValue(mockPrep);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { plan: 'growth', paymentMethodId: 'pm_1' };
      const res = await controller.prepareRazorpayPayment(req, dto);

      expect(service.prepareRazorpayPayment).toHaveBeenCalledWith('ws_123', dto);
      expect(res.data).toEqual(mockPrep);
    });
  });

  describe('razorpayWebhook', () => {
    it('should reject razorpay webhook if signature header is missing in non-mock mode', async () => {
      delete process.env.MOCK_SERVICES;
      const req = { rawBody: Buffer.from('{"event":"payment.captured"}'), body: {} } as any;
      await expect(controller.razorpayWebhook(req, '')).rejects.toThrow(UnauthorizedException);
    });

    it('should reject razorpay webhook with invalid HMAC signature in non-mock mode', async () => {
      delete process.env.MOCK_SERVICES;
      const rawBody = Buffer.from('{"event":"payment.captured"}');
      const req = { rawBody, body: { event: 'payment.captured', payload: {} } } as any;
      await expect(controller.razorpayWebhook(req, 'invalid_hmac_signature')).rejects.toThrow(UnauthorizedException);
    });

    it('should verify HMAC signature using RAZORPAY_WEBHOOK_SECRET and forward eventId in non-mock mode', async () => {
      delete process.env.MOCK_SERVICES;
      const rawBody = Buffer.from('{"event":"token.confirmed","payload":{"token":{"entity":{"id":"tok_1"}}}}');
      const validSig = crypto.createHmac('sha256', 'rzp_webhook_mock').update(rawBody).digest('hex');
      const req = {
        rawBody,
        body: { event: 'token.confirmed', payload: { token: { entity: { id: 'tok_1' } } } },
      } as any;

      const res = await controller.razorpayWebhook(req, validSig, 'evt_hdr_123');
      expect(res.success).toBe(true);
      expect(service.handleRazorpayWebhook).toHaveBeenCalledWith(
        'token.confirmed',
        expect.any(Object),
        'evt_hdr_123',
      );
    });

    it('should process razorpay webhook successfully when signature is valid in mock mode', async () => {
      process.env.MOCK_SERVICES = 'true';
      const req = {
        body: { event: 'payment.captured', payload: { payment: { entity: { notes: { workspaceId: 'ws_123' } } } } },
      } as any;

      const res = await controller.razorpayWebhook(req, 'mock_sig');
      expect(res.success).toBe(true);
      expect(service.handleRazorpayWebhook).toHaveBeenCalledWith('payment.captured', expect.any(Object), undefined);
    });
  });

  describe('stripeWebhook', () => {
    it('should process stripe webhook successfully in mock mode', async () => {
      process.env.MOCK_SERVICES = 'true';
      const req = {
        body: { type: 'checkout.session.completed', data: { object: { metadata: { workspaceId: 'ws_123' } } } },
      } as any;

      const res = await controller.stripeWebhook(req, 't=123,v1=mock_sig');
      expect(res.success).toBe(true);
      expect(service.handleStripeWebhook).toHaveBeenCalledWith('checkout.session.completed', req.body);
    });
  });

  describe('getWholesaleUsage', () => {
    it('should return wholesale usage data for agency workspace', async () => {
      const mockUsage = { subAccountsCount: 2, usageStats: { totalCost: 10 } };
      service.calculateWholesaleUsage.mockResolvedValue(mockUsage as any);

      const req = { workspaceId: 'agency_1' } as any;
      const res = await controller.getWholesaleUsage(req);

      expect(service.calculateWholesaleUsage).toHaveBeenCalledWith('agency_1');
      expect(res.data).toEqual(mockUsage);
    });
  });

  describe('getInvoices', () => {
    it('should return invoices for given workspace', async () => {
      const mockInvoices = [{ _id: 'inv_1' }] as any;
      service.getInvoices.mockResolvedValue(mockInvoices);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.getInvoices(req);

      expect(service.getInvoices).toHaveBeenCalledWith('ws_123');
      expect(res.data).toEqual(mockInvoices);
    });
  });

  describe('verifyRazorpay', () => {
    it('should verify razorpay payment via service', async () => {
      const mockResult = { success: true, message: 'Verified', transactionId: 'pay_123' };
      service.verifyRazorpayPayment.mockResolvedValue(mockResult as any);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { razorpay_order_id: 'ord_1', razorpay_payment_id: 'pay_123', razorpay_signature: 'sig_1' };
      const res = await controller.verifyRazorpay(req, dto);

      expect(service.verifyRazorpayPayment).toHaveBeenCalledWith('ws_123', dto);
      expect(res.data).toEqual(mockResult);
    });
  });

  describe('verifyStripe', () => {
    it('should verify stripe session via service', async () => {
      const mockResult = { success: true, message: 'Verified', sessionId: 'cs_123' };
      service.verifyStripeSession.mockResolvedValue(mockResult as any);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { sessionId: 'cs_123' };
      const res = await controller.verifyStripe(req, dto);

      expect(service.verifyStripeSession).toHaveBeenCalledWith('ws_123', 'cs_123');
      expect(res.data).toEqual(mockResult);
    });
  });

  describe('cancelSubscription', () => {
    it('should cancel subscription via service', async () => {
      const mockResult = { success: true, cancelAtPeriodEnd: true, message: 'Canceled' };
      service.cancelSubscription.mockResolvedValue(mockResult as any);

      const req = { workspaceId: 'ws_123' } as any;
      const dto = { reason: 'Cost concerns' };
      const res = await controller.cancelSubscription(req, dto);

      expect(service.cancelSubscription).toHaveBeenCalledWith('ws_123', 'Cost concerns');
      expect(res.data).toEqual(mockResult);
    });
  });

  describe('getInvoice', () => {
    it('should return invoice details by id', async () => {
      const mockInvoice = { invoiceNumber: 'INV-123', totalAmount: 4719 };
      service.getInvoiceById.mockResolvedValue(mockInvoice as any);

      const req = { workspaceId: 'ws_123' } as any;
      const res = await controller.getInvoice(req, 'INV-123');

      expect(service.getInvoiceById).toHaveBeenCalledWith('ws_123', 'INV-123');
      expect(res.data).toEqual(mockInvoice);
    });
  });
});
