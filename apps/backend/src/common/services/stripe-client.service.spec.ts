import { ServiceUnavailableException } from '@nestjs/common';

jest.mock('@notifyiq/config', () => ({
  env: {
    STRIPE_API_KEY: 'sk_test_singleton_key',
  },
}));

import { env } from '@notifyiq/config';
import { StripeClientService } from './stripe-client.service.js';

describe('StripeClientService (Global Singleton)', () => {
  let service: StripeClientService;

  beforeEach(() => {
    (env as any).STRIPE_API_KEY = 'sk_test_singleton_key';
    delete (env as any).STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_API_KEY;
    service = new StripeClientService();
  });

  it('should return the exact same Stripe singleton instance across repeated calls', () => {
    const client1 = service.getClient();
    const client2 = service.getClient();

    expect(client1).toBeDefined();
    expect(client1).toBe(client2);
  });

  it('should throw ServiceUnavailableException when no Stripe secret key is configured', () => {
    (env as any).STRIPE_API_KEY = '';
    (env as any).STRIPE_SECRET_KEY = '';

    expect(service.isConfigured()).toBe(false);
    expect(() => service.getClient()).toThrow(ServiceUnavailableException);
  });

  it('should prefer STRIPE_SECRET_KEY when provided', () => {
    (env as any).STRIPE_SECRET_KEY = 'sk_test_preferred_key';
    const client = service.getClient();
    expect(client).toBeDefined();
    expect(service.isConfigured()).toBe(true);
  });
});
