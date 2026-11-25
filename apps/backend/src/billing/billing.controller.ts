import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Headers,
  Req,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
  UseGuards,
  Optional,
} from '@nestjs/common';
import crypto from 'crypto';
import { env } from '@notifyiq/config';
import { BillingService } from './billing.service.js';
import { StripeClientService } from '../common/services/stripe-client.service.js';
import {
  CheckoutDto,
  RazorpayOrderDto,
  ChargeDto,
  VerifyRazorpayDto,
  VerifyStripeDto,
  CancelSubscriptionDto,
  CreatePaymentIntentDto,
  ConfirmPaymentIntentDto,
  CreateSetupIntentDto,
  ConfirmSetupIntentDto,
  RazorpayTokenizeDto,
  VerifyRazorpayTokenDto,
  PrepareRazorpayPaymentDto,
  UpdateBillingSettingsDto,
  AddPaymentMethodDto,
  ValidateCouponDto,
} from './dto/index.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
  body: any;
}

@Controller('api/billing')
export class BillingController {
  constructor(
    private readonly billingService: BillingService,
    @Optional() private readonly stripeClientService?: StripeClientService,
  ) {}

  @Get('plans')
  async getPublicPlans() {
    const plans = await this.billingService.getPublicPlans();
    return {
      message: 'Subscription plans retrieved successfully',
      data: plans,
    };
  }

  @Post('stripe/checkout')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async createStripeCheckout(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CheckoutDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const plan = dto?.plan || 'growth';
    const session = dto?.billingDetails !== undefined
      ? await this.billingService.createStripeCheckoutSession(workspaceId, plan, dto.billingDetails)
      : await this.billingService.createStripeCheckoutSession(workspaceId, plan);
    return {
      message: 'Stripe Checkout Session initialized',
      data: session,
    };
  }

  @Get('public-keys')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getPublicKeys() {
    return {
      message: 'Gateway public keys retrieved successfully',
      data: {
        stripePublishableKey: env.STRIPE_PUBLISHABLE_KEY || '',
        razorpayKeyId: env.RAZORPAY_KEY_ID || '',
      },
    };
  }

  @Post('coupons/validate')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async validateCoupon(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ValidateCouponDto,
  ) {
    const result = await this.billingService.validateCoupon(dto.code, dto.plan, dto.currency);
    return {
      message: result.message || 'Coupon validated successfully',
      data: result,
    };
  }

  @Post('stripe/setup-intent')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async createStripeSetupIntent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSetupIntentDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.createStripeSetupIntent(workspaceId, dto?.isDefault);
    return {
      message: 'Stripe SetupIntent initialized',
      data: result,
    };
  }

  @Post('stripe/confirm-setup-intent')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async confirmStripeSetupIntent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ConfirmSetupIntentDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.confirmStripeSetupIntent(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('razorpay/tokenize')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async tokenizeRazorpayMethod(
    @Req() req: AuthenticatedRequest,
    @Body() dto: RazorpayTokenizeDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.tokenizeRazorpayMethod(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('razorpay/tokenize-verify')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async verifyRazorpayTokenOrder(
    @Req() req: AuthenticatedRequest,
    @Body() dto: VerifyRazorpayTokenDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.verifyRazorpayTokenOrder(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('razorpay/prepare-payment')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async prepareRazorpayPayment(
    @Req() req: AuthenticatedRequest,
    @Body() dto: PrepareRazorpayPaymentDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.prepareRazorpayPayment(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('stripe/payment-intent')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async createStripePaymentIntent(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreatePaymentIntentDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const plan = dto?.plan || 'growth';
    const result = await this.billingService.createStripePaymentIntent(
      workspaceId,
      plan,
      dto?.paymentMethodId,
      dto?.billingDetails,
      dto?.couponCode,
    );
    return {
      message: 'Stripe PaymentIntent generated',
      data: result,
    };
  }

  @Post('stripe/confirm-payment')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async confirmStripePayment(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ConfirmPaymentIntentDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.confirmStripePaymentIntent(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('charge')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async payWithMethod(
    @Req() req: AuthenticatedRequest,
    @Body() dto: ChargeDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.payWithMethod(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('razorpay/verify')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async verifyRazorpay(
    @Req() req: AuthenticatedRequest,
    @Body() dto: VerifyRazorpayDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.verifyRazorpayPayment(workspaceId, dto);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('stripe/verify')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async verifyStripe(
    @Req() req: AuthenticatedRequest,
    @Body() dto: VerifyStripeDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.verifyStripeSession(workspaceId, dto.sessionId);
    return {
      message: result.message,
      data: result,
    };
  }

  @Post('cancel-subscription')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async cancelSubscription(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CancelSubscriptionDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.billingService.cancelSubscription(workspaceId, dto?.reason);
    return {
      message: result.message,
      data: result,
    };
  }

  @Get('invoices/:id')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getInvoice(
    @Req() req: AuthenticatedRequest,
    @Param('id') invoiceId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const invoice = await this.billingService.getInvoiceById(workspaceId, invoiceId);
    return {
      message: 'Invoice details retrieved successfully',
      data: invoice,
    };
  }

  @Post('razorpay/order')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async createRazorpayOrder(
    @Req() req: AuthenticatedRequest,
    @Body() dto: RazorpayOrderDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const order = await this.billingService.createRazorpayOrder(
      workspaceId,
      dto?.amount,
      dto?.plan,
    );
    return {
      message: `Razorpay Order created in ${order.currency}`,
      data: order,
    };
  }

  @Post('razorpay/webhook')
  @HttpCode(HttpStatus.OK)
  async razorpayWebhook(
    @Req() req: RequestWithRawBody,
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') headerEventId?: string,
  ) {
    const isMock = process.env.MOCK_SERVICES === 'true';
    if (!isMock) {
      const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || env.RAZORPAY_KEY_SECRET;
      if (!webhookSecret) {
        throw new BadRequestException('Razorpay webhook secret is not configured');
      }

      if (!signature) {
        throw new UnauthorizedException('Missing signature header');
      }

      if (!req.rawBody) {
        throw new BadRequestException('Raw request body is required for verification');
      }

      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(req.rawBody)
        .digest('hex');

      const expectedBuf = Buffer.from(expectedSignature, 'utf8');
      const actualBuf = Buffer.from(signature, 'utf8');
      if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
        throw new UnauthorizedException('Invalid signature');
      }
    }

    const { event, payload } = req.body;
    await this.billingService.handleRazorpayWebhook(event, payload, headerEventId);

    return { success: true };
  }

  @Post('stripe/webhook')
  @HttpCode(HttpStatus.OK)
  async stripeWebhook(
    @Req() req: RequestWithRawBody,
    @Headers('stripe-signature') signature: string,
  ) {
    const isMock = process.env.MOCK_SERVICES === 'true';
    let verifiedPayload = req.body;
    // console.log("VerifiedPayload", req.body);
    console.log("ISMOCK", isMock, "process.env.MOCK_SERVICES", process.env.MOCK_SERVICES, "env webhook", env.STRIPE_WEBHOOK_SECRET);
    if (!isMock) {
      const webhookSecret = env.STRIPE_WEBHOOK_SECRET;
      if (!webhookSecret) {
        throw new BadRequestException('Stripe webhook secret is not configured');
      }

      if (!signature) {
        throw new UnauthorizedException('Missing signature header');
      }

      if (!req.rawBody) {
        throw new BadRequestException('Raw request body is required for verification');
      }

      if (!this.stripeClientService) {
        throw new ServiceUnavailableException('Stripe client service is unavailable');
      }

      try {
        verifiedPayload = this.stripeClientService.constructWebhookEvent(
          req.rawBody,
          signature,
          webhookSecret,
        );
      } catch (err: any) {
        console.error(err);
        throw new UnauthorizedException(`Invalid signature verification: ${err.message}`);
      }
    }

    const event = verifiedPayload?.type;
    console.log("RAW PAYLOAD: ", req.body);
    console.log("VERIFIED PAYLOAD: ", verifiedPayload);
    await this.billingService.handleStripeWebhook(event, verifiedPayload);

    return { success: true };
  }

  @Get('wholesale-usage')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getWholesaleUsage(@Req() req: AuthenticatedRequest) {
    const agencyWorkspaceId = req.workspaceId as string;
    const usage = await this.billingService.calculateWholesaleUsage(agencyWorkspaceId);
    return {
      message: 'Wholesale agency usage stats retrieved successfully',
      data: usage,
    };
  }

  @Get('usage-metrics')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getUsageMetrics(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const metrics = await this.billingService.getWorkspaceUsageMetrics(workspaceId);
    return {
      message: 'Workspace usage metrics retrieved successfully',
      data: metrics,
    };
  }

  @Get('invoices')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getInvoices(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const invoices = await this.billingService.getInvoices(workspaceId);
    return {
      message: 'Invoices retrieved successfully',
      data: invoices,
    };
  }

  @Get('settings')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getBillingSettings(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const settings = await this.billingService.getBillingSettings(workspaceId);
    return {
      message: 'Billing settings retrieved successfully',
      data: settings,
    };
  }

  @Patch('settings')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async updateBillingSettings(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdateBillingSettingsDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const updated = await this.billingService.updateBillingSettings(workspaceId, dto);
    return {
      message: 'Billing settings updated successfully',
      data: updated,
    };
  }

  @Post('payment-methods')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async addPaymentMethod(
    @Req() req: AuthenticatedRequest,
    @Body() dto: AddPaymentMethodDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const methods = await this.billingService.addPaymentMethod(workspaceId, dto);
    return {
      message: 'Payment method added successfully',
      data: methods,
    };
  }

  @Delete('payment-methods/:id')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async deletePaymentMethod(
    @Req() req: AuthenticatedRequest,
    @Param('id') methodId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const methods = await this.billingService.deletePaymentMethod(workspaceId, methodId);
    return {
      message: 'Payment method removed successfully',
      data: methods,
    };
  }

  @Patch('payment-methods/:id/default')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async setDefaultPaymentMethod(
    @Req() req: AuthenticatedRequest,
    @Param('id') methodId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const methods = await this.billingService.setDefaultPaymentMethod(workspaceId, methodId);
    return {
      message: 'Default payment method updated',
      data: methods,
    };
  }
}
