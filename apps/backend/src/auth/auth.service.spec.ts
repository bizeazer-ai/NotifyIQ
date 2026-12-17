import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { User } from '../database/schemas/user.schema.js';
import { AuditLog } from '../database/schemas/audit-log.schema.js';
import { EmailService } from '../email/email.service.js';

// Mock config globally
jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret', CLIENT_URL: 'http://localhost:5173' },
}));

describe('AuthService', () => {
  let service: AuthService;
  let mockUserModel: any;
  let mockWorkspaceModel: any;
  let mockAuditLogModel: any;
  let mockEmailService: any;

  beforeEach(async () => {
    mockUserModel = {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };

    mockWorkspaceModel = {
      create: jest.fn(),
      findById: jest.fn(),
    };

    mockAuditLogModel = {
      create: jest.fn(),
    };

    mockEmailService = {
      sendVerificationEmail: jest.fn().mockResolvedValue({ success: true, id: 'email-123' }),
      sendPasswordResetEmail: jest.fn().mockResolvedValue({ success: true, id: 'email-456' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(AuditLog.name), useValue: mockAuditLogModel },
        { provide: EmailService, useValue: mockEmailService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('register', () => {
    it('should throw ConflictException if user already exists', async () => {
      mockUserModel.findOne.mockResolvedValue({ email: 'test@example.com' });

      await expect(
        service.register({
          email: 'test@example.com',
          password: 'password123',
          workspaceName: 'Test Corp',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should register workspace, create unverified user, and send verification email', async () => {
      mockUserModel.findOne.mockResolvedValue(null);
      mockWorkspaceModel.create.mockResolvedValue({
        _id: 'ws123',
        name: 'Test Corp',
        slug: 'test-corp',
      });
      mockUserModel.create.mockResolvedValue({
        _id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        isEmailVerified: false,
      });

      const res = await service.register({
        email: 'test@example.com',
        password: 'password123',
        workspaceName: 'Test Corp',
      });

      expect(res.requiresVerification).toBe(true);
      expect(res.email).toBe('test@example.com');
      expect(mockEmailService.sendVerificationEmail).toHaveBeenCalledWith(
        'test@example.com',
        'Test User',
        expect.any(String),
      );
    });
  });

  describe('verifyEmail', () => {
    it('should throw BadRequestException if token is invalid or expired', async () => {
      mockUserModel.findOne.mockResolvedValue(null);

      await expect(service.verifyEmail({ token: 'invalid-token' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should verify email and return auth token and workspace', async () => {
      const mockUser = {
        _id: 'user123',
        email: 'test@example.com',
        name: 'Test User',
        role: 'admin',
        isEmailVerified: false,
        emailVerificationToken: 'valid-token',
        workspaceId: 'ws123',
        save: jest.fn().mockResolvedValue(true),
      };
      mockUserModel.findOne.mockResolvedValue(mockUser);
      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws123',
        name: 'Test Corp',
        slug: 'test-corp',
      });

      const res = await service.verifyEmail({ token: 'valid-token' });

      expect(mockUser.isEmailVerified).toBe(true);
      expect(mockUser.emailVerificationToken).toBeNull();
      expect(mockUser.save).toHaveBeenCalled();
      expect(res.token).toBeDefined();
      expect(res.user.email).toBe('test@example.com');
      expect(res.workspace.id).toBe('ws123');
    });
  });

  describe('forgotPassword & resetPassword', () => {
    it('should generate reset token and send reset email', async () => {
      const mockUser = {
        email: 'test@example.com',
        name: 'Test User',
        save: jest.fn().mockResolvedValue(true),
      };
      mockUserModel.findOne.mockResolvedValue(mockUser);

      const res = await service.forgotPassword({ email: 'test@example.com' });
      expect(res.success).toBe(true);
      expect(mockEmailService.sendPasswordResetEmail).toHaveBeenCalledWith(
        'test@example.com',
        'Test User',
        expect.any(String),
      );
    });

    it('should throw BadRequestException on invalid reset token', async () => {
      mockUserModel.findOne.mockResolvedValue(null);

      await expect(
        service.resetPassword({ token: 'invalid-token', newPassword: 'newPassword123' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should handle forgotPassword across multiple workspace accounts when workspaceId is provided or omitted', async () => {
      const user1 = { email: 'multi@corp.com', name: 'U1', workspaceId: 'ws1', save: jest.fn().mockResolvedValue(true) };
      const user2 = { email: 'multi@corp.com', name: 'U2', workspaceId: 'ws2', save: jest.fn().mockResolvedValue(true) };
      mockUserModel.find = jest.fn().mockResolvedValue([user1, user2]);
      mockUserModel.findOne.mockResolvedValue(user2);

      await service.forgotPassword({ email: 'multi@corp.com', workspaceId: 'ws2' });
      expect(mockUserModel.findOne).toHaveBeenCalledWith({ email: 'multi@corp.com', workspaceId: 'ws2' });
      expect(mockEmailService.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

      mockEmailService.sendPasswordResetEmail.mockClear();
      await service.forgotPassword({ email: 'multi@corp.com' });
      expect(mockEmailService.sendPasswordResetEmail).toHaveBeenCalledTimes(2);
    });
  });

  describe('login verification check', () => {
    it('should throw ForbiddenException if user is not verified', async () => {
      jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true as never));

      mockUserModel.findOne.mockResolvedValue({
        email: 'unverified@example.com',
        passwordHash: 'hashed',
        isEmailVerified: false,
      });

      await expect(
        service.login({ email: 'unverified@example.com', password: 'password123' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should authenticate user with workspaceId for multi-tenant isolation', async () => {
      jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true as never));

      mockUserModel.findOne.mockResolvedValue({
        _id: 'user_multi',
        email: 'user@tenant.com',
        passwordHash: 'hashed',
        role: 'admin',
        isEmailVerified: true,
        workspaceId: 'ws_target',
      });

      mockWorkspaceModel.findById.mockResolvedValue({
        _id: 'ws_target',
        name: 'Target Workspace',
        slug: 'target-ws',
      });

      const res = await service.login({
        email: 'user@tenant.com',
        password: 'password123',
        workspaceId: 'ws_target',
      });

      expect(mockUserModel.findOne).toHaveBeenCalledWith({
        email: 'user@tenant.com',
        workspaceId: 'ws_target',
      });
      expect(res.workspace.id).toBe('ws_target');
      expect(res.workspace.branding).toBeDefined();
      expect(res.workspace.branding.brandName).toBe('Target Workspace');
    });

    it('should prompt workspace selection when multiple workspaces share credentials', async () => {
      jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true as never));

      mockUserModel.find = jest.fn().mockResolvedValue([
        { _id: 'u1', email: 'multi@corp.com', passwordHash: 'hashed', workspaceId: 'ws1', role: 'admin' },
        { _id: 'u2', email: 'multi@corp.com', passwordHash: 'hashed', workspaceId: 'ws2', role: 'agent' },
      ]);

      mockWorkspaceModel.find = jest.fn().mockResolvedValue([
        { _id: 'ws1', name: 'WS 1', slug: 'ws-1' },
        { _id: 'ws2', name: 'WS 2', slug: 'ws-2' },
      ]);

      try {
        await service.login({ email: 'multi@corp.com', password: 'password123' });
        fail('Should have thrown ConflictException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const resp = err.getResponse();
        expect(resp.error).toBe('MultipleWorkspacesFound');
        expect(resp.workspaces).toHaveLength(2);
        expect(resp.workspaces[0]).toEqual({ id: 'ws1', name: 'WS 1', slug: 'ws-1', role: 'admin' });
        expect(resp.workspaces[1]).toEqual({ id: 'ws2', name: 'WS 2', slug: 'ws-2', role: 'agent' });
      }
    });
  });

  describe('onModuleInit security checks', () => {
    it('should throw if JWT_SECRET is unset', () => {
      const { env } = require('@notifyiq/config');
      const original = env.JWT_SECRET;
      env.JWT_SECRET = '';

      expect(() => service.onModuleInit()).toThrow('CRITICAL SECURITY ERROR');

      env.JWT_SECRET = original;
    });
  });
});
