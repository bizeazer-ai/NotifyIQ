import { ExecutionContext, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { WhmcsPartnerGuard } from './whmcs.controller.js';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret', CLIENT_URL: 'https://console.notifyiq.app' },
}));

describe('WhmcsPartnerGuard', () => {
  const makeContext = (headers: Record<string, string>): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    }) as unknown as ExecutionContext;

  const prevSecret = process.env.WHMCS_PARTNER_SECRET;

  afterEach(() => {
    process.env.WHMCS_PARTNER_SECRET = prevSecret;
  });

  it('should fail closed when WHMCS_PARTNER_SECRET is unconfigured', () => {
    delete process.env.WHMCS_PARTNER_SECRET;
    const guard = new WhmcsPartnerGuard();
    expect(() => guard.canActivate(makeContext({ 'x-whmcs-secret': 'anything' }))).toThrow(
      ServiceUnavailableException,
    );
  });

  it('should reject missing or invalid partner secret', () => {
    process.env.WHMCS_PARTNER_SECRET = 'super_partner_secret_123';
    const guard = new WhmcsPartnerGuard();
    expect(() => guard.canActivate(makeContext({}))).toThrow(UnauthorizedException);
    expect(() => guard.canActivate(makeContext({ 'x-whmcs-secret': 'wrong_secret' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('should allow valid partner secret via x-whmcs-secret', () => {
    process.env.WHMCS_PARTNER_SECRET = 'super_partner_secret_123';
    const guard = new WhmcsPartnerGuard();
    expect(guard.canActivate(makeContext({ 'x-whmcs-secret': 'super_partner_secret_123' }))).toBe(true);
  });
});
