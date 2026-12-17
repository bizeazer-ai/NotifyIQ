import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthGuard } from './auth.guard.js';
import { ApiKeyGuard, RequireScopes, extractApiKeyPrefix } from './api-key.guard.js';
import { WorkspaceGuard } from './workspace.guard.js';
import { PlatformFeature } from '../services/subscription-lock.service.js';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret' },
}));

describe('AuthGuard, ApiKeyGuard & WorkspaceGuard (API Key Integration)', () => {
  const workspaceId = '507f1f77bcf86cd799439011';
  const otherWorkspaceId = '507f1f77bcf86cd799439099';
  const rawSecretKey = 'nq_live_a1b2c3d4e5f60718293a4b5c6d7e8f901122334455667788';
  const expectedPrefix = 'nq_live_a1b2c3d4';

  const makeContext = (headers: Record<string, string>, params: Record<string, any> = {}): {
    ctx: ExecutionContext;
    req: any;
  } => {
    const req: any = { headers, params };
    const handler = () => {};
    class TestCtrl {}
    const ctx = {
      getHandler: () => handler,
      getClass: () => TestCtrl,
      switchToHttp: () => ({
        getRequest: () => req,
      }),
    } as unknown as ExecutionContext;
    return { ctx, req };
  };

  it('extractApiKeyPrefix should match ApiKeysService 16-char nq_live_<8> format', () => {
    expect(extractApiKeyPrefix(rawSecretKey)).toBe(expectedPrefix);
    expect(extractApiKeyPrefix('nq_live_abc12345_extra')).toBe('nq_live_abc12345');
  });

  describe('AuthGuard with API Keys', () => {
    let keyHash: string;
    let mockApiKeyModel: any;
    let mockSubscriptionLock: any;
    let reflector: Reflector;

    beforeAll(async () => {
      keyHash = await bcrypt.hash(rawSecretKey, 4);
    });

    beforeEach(() => {
      mockApiKeyModel = {
        findOne: jest.fn().mockResolvedValue({
          _id: 'key_1',
          workspaceId,
          name: 'ERP Sync Key',
          keyPrefix: expectedPrefix,
          keyHash,
          scopes: ['flows', 'read'],
          expiresAt: null,
        }),
        updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      };

      mockSubscriptionLock = {
        assertFeatureAccess: jest.fn().mockResolvedValue(true),
      };

      reflector = new Reflector();
    });

    it('should authenticate via x-api-key header, verify SubscriptionLock, and enforce @RequireScopes', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['flows', 'send']);
      const guard = new AuthGuard(mockApiKeyModel, mockSubscriptionLock, reflector);
      const { ctx, req } = makeContext({ 'x-api-key': rawSecretKey });

      const allowed = await guard.canActivate(ctx);
      expect(allowed).toBe(true);
      expect(mockApiKeyModel.findOne).toHaveBeenCalledWith({ keyPrefix: expectedPrefix });
      expect(mockSubscriptionLock.assertFeatureAccess).toHaveBeenCalledWith(
        workspaceId,
        PlatformFeature.API_KEYS,
      );
      expect(req.workspaceId).toBe(workspaceId);
      expect(req.apiKey.scopes).toEqual(['flows', 'read']);
    });

    it('should authenticate via Authorization: Bearer nq_... header', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['read']);
      const guard = new AuthGuard(mockApiKeyModel, mockSubscriptionLock, reflector);
      const { ctx, req } = makeContext({ authorization: `Bearer ${rawSecretKey}` });

      const allowed = await guard.canActivate(ctx);
      expect(allowed).toBe(true);
      expect(req.workspaceId).toBe(workspaceId);
      expect(req.user.userId).toBe('api_key_key_1');
    });

    it('should throw ForbiddenException when API key lacks required scope', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['webhook']);
      const guard = new AuthGuard(mockApiKeyModel, mockSubscriptionLock, reflector);
      const { ctx } = makeContext({ 'x-api-key': rawSecretKey });

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    });

    it('should permit any scope when API key has "all" scope', async () => {
      mockApiKeyModel.findOne.mockResolvedValue({
        _id: 'key_all',
        workspaceId,
        name: 'Master Key',
        keyPrefix: expectedPrefix,
        keyHash,
        scopes: ['all'],
        expiresAt: null,
      });
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['webhook']);
      const guard = new AuthGuard(mockApiKeyModel, mockSubscriptionLock, reflector);
      const { ctx } = makeContext({ 'x-api-key': rawSecretKey });

      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    });

    it('should reject expired API key with UnauthorizedException', async () => {
      mockApiKeyModel.findOne.mockResolvedValue({
        _id: 'key_exp',
        workspaceId,
        name: 'Expired Key',
        keyPrefix: expectedPrefix,
        keyHash,
        scopes: ['flows'],
        expiresAt: new Date(Date.now() - 60_000),
      });
      const guard = new AuthGuard(mockApiKeyModel, mockSubscriptionLock, reflector);
      const { ctx } = makeContext({ 'x-api-key': rawSecretKey });

      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('ApiKeyGuard', () => {
    it('should validate Bearer nq_... key and enforce @RequireScopes', async () => {
      const keyHash = await bcrypt.hash(rawSecretKey, 4);
      const mockModel: any = {
        findOne: jest.fn().mockResolvedValue({
          _id: 'key_2',
          workspaceId,
          name: 'Flow Key',
          keyPrefix: expectedPrefix,
          keyHash,
          scopes: ['flows'],
          expiresAt: null,
        }),
        updateOne: jest.fn().mockResolvedValue({}),
      };
      const reflector = new Reflector();
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['flows']);

      const guard = new ApiKeyGuard(mockModel, undefined, reflector);
      const { ctx, req } = makeContext({ authorization: `Bearer ${rawSecretKey}` });

      await expect(guard.canActivate(ctx)).resolves.toBe(true);
      expect(req.workspaceId).toBe(workspaceId);
      expect(RequireScopes('flows')).toBeDefined();
    });
  });

  describe('WorkspaceGuard tenant isolation', () => {
    it('should reject mismatched x-workspace-id header when request.workspaceId is already bound', async () => {
      const mockWsModel: any = {
        findById: jest.fn(),
      };
      const guard = new WorkspaceGuard(mockWsModel);
      const req: any = {
        workspaceId,
        headers: { 'x-workspace-id': otherWorkspaceId },
        params: {},
      };
      const ctx = {
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext;

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
      expect(mockWsModel.findById).not.toHaveBeenCalled();
    });

    it('should reject ws_mock_default when MOCK_SERVICES is not true', async () => {
      const prevMock = process.env.MOCK_SERVICES;
      const prevEnv = process.env.NODE_ENV;
      process.env.MOCK_SERVICES = 'false';
      process.env.NODE_ENV = 'production';
      try {
        const mockWsModel: any = { findById: jest.fn().mockResolvedValue(null) };
        const guard = new WorkspaceGuard(mockWsModel);
        const req: any = { workspaceId: 'ws_mock_default', headers: {}, params: {} };
        const ctx = {
          switchToHttp: () => ({ getRequest: () => req }),
        } as unknown as ExecutionContext;
        await expect(guard.canActivate(ctx)).rejects.toThrow();
      } finally {
        process.env.MOCK_SERVICES = prevMock;
        process.env.NODE_ENV = prevEnv;
      }
    });
  });

  describe('AuthGuard mock token gating', () => {
    it('should reject mock-jwt-token-admin-notifyiq unless MOCK_SERVICES=true and non-production', async () => {
      const prevMock = process.env.MOCK_SERVICES;
      const prevEnv = process.env.NODE_ENV;
      const guard = new AuthGuard();

      try {
        process.env.MOCK_SERVICES = 'false';
        process.env.NODE_ENV = 'development';
        const { ctx: ctx1 } = makeContext({ authorization: 'Bearer mock-jwt-token-admin-notifyiq' });
        await expect(guard.canActivate(ctx1)).rejects.toThrow(UnauthorizedException);

        process.env.MOCK_SERVICES = 'true';
        process.env.NODE_ENV = 'production';
        const { ctx: ctx2 } = makeContext({ authorization: 'Bearer mock-jwt-token-admin-notifyiq' });
        await expect(guard.canActivate(ctx2)).rejects.toThrow(UnauthorizedException);

        process.env.MOCK_SERVICES = 'true';
        process.env.NODE_ENV = 'test';
        const { ctx: ctx3, req: req3 } = makeContext({ authorization: 'Bearer mock-jwt-token-admin-notifyiq' });
        await expect(guard.canActivate(ctx3)).resolves.toBe(true);
        expect(req3.workspaceId).toBe('ws_mock_default');
      } finally {
        process.env.MOCK_SERVICES = prevMock;
        process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
