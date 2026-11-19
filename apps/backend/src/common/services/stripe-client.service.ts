import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';
import { env } from '@notifyiq/config';

export const STRIPE_API_VERSION = '2025-01-27.acacia' as any;

/**
 * Global singleton provider for the Stripe SDK client.
 * Guarantees ONE shared Stripe instance across BillingService, BillingController,
 * and AdminBillingService rather than scattering `new Stripe(...)` per request.
 */
@Injectable()
export class StripeClientService {
  private readonly logger = new Logger(StripeClientService.name);
  private client: Stripe | null = null;
  private initializedKey: string | null = null;

  private resolveSecretKey(): string {
    return (
      (env as any).STRIPE_SECRET_KEY ||
      env.STRIPE_API_KEY ||
      process.env.STRIPE_SECRET_KEY ||
      process.env.STRIPE_API_KEY ||
      ''
    ).trim();
  }

  /**
   * Returns true if a Stripe secret key is configured in the environment.
   */
  isConfigured(): boolean {
    return this.resolveSecretKey().length > 0;
  }

  /**
   * Returns true when Stripe operations should execute in mock mode.
   */
  isMockMode(): boolean {
    return process.env.MOCK_SERVICES === 'true' || !this.isConfigured();
  }

  /**
   * Returns the singleton Stripe SDK instance.
   * Throws ServiceUnavailableException if no Stripe secret key is configured.
   */
  getClient(): Stripe {
    const apiKey = this.resolveSecretKey();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Stripe payment gateway is not configured (STRIPE_SECRET_KEY / STRIPE_API_KEY missing).',
      );
    }

    if (!this.client || this.initializedKey !== apiKey) {
      this.client = new Stripe(apiKey, { apiVersion: STRIPE_API_VERSION });
      this.initializedKey = apiKey;
      this.logger.log('[StripeClientService] Initialized singleton Stripe SDK client');
    }

    return this.client;
  }

  /**
   * Verifies and constructs a Stripe webhook event without instantiating ad-hoc Stripe clients.
   */
  constructWebhookEvent(
    rawBody: Buffer | string,
    signature: string,
    webhookSecret: string,
  ): Stripe.Event {
    if (this.isConfigured()) {
      return this.getClient().webhooks.constructEvent(rawBody, signature, webhookSecret);
    }
    return Stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  }
}
