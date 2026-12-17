import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test_secret' },
}));

import { WorkspacesService } from './workspaces.service.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { AuditLog } from '../database/schemas/audit-log.schema.js';
import { User } from '../database/schemas/user.schema.js';
import { NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import dns from 'dns';

describe('WorkspacesService Whitelabel Architecture', () => {
  let service: WorkspacesService;

  const mockParentWorkspace = {
    _id: 'parent_agency_123',
    name: 'Master Agency',
    whitelabel: {
      logoUrl: 'https://agency.com/logo.png',
      brandColor: '#2563eb',
      customDomain: 'app.agency.com',
    },
  };

  const mockSubWorkspace = {
    _id: 'sub_ws_456',
    name: 'Client Workspace',
    save: jest.fn().mockResolvedValue(true),
    markModified: jest.fn(),
    whitelabel: {
      parentAgencyId: 'parent_agency_123',
    },
  };

  const mockWorkspaceModel = {
    findById: jest.fn(),
    findOne: jest.fn(),
  };

  const mockAuditLogModel = {
    create: jest.fn().mockResolvedValue({}),
  };

  const mockUserModel = {
    find: jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue([
        { _id: 'user_1', name: 'Alice Agent', email: 'alice@example.com', role: 'agent' },
      ]),
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    process.env.MOCK_SERVICES = 'true';

    mockWorkspaceModel.findOne.mockResolvedValue(null);

    mockSubWorkspace.whitelabel = {
      parentAgencyId: 'parent_agency_123',
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WorkspacesService,
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(AuditLog.name), useValue: mockAuditLogModel },
        { provide: getModelToken(User.name), useValue: mockUserModel },
      ],
    }).compile();

    service = module.get<WorkspacesService>(WorkspacesService);
  });

  describe('updateWhitelabelBranding', () => {
    it('should update workspace logoUrl, brandColor, and customDomain', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(mockSubWorkspace);

      const result = await service.updateWhitelabelBranding('sub_ws_456', {
        brandName: 'Acme Portal',
        logoUrl: 'https://client.com/logo.png',
        brandColor: '#ea580c',
        accentColor: '#10b981',
        themeMode: 'dark',
        customDomain: 'portal.client.com',
      });

      expect(mockSubWorkspace.markModified).toHaveBeenCalledWith('whitelabel');
      expect(mockSubWorkspace.save).toHaveBeenCalled();
      expect(result.whitelabel?.logoUrl).toBe('https://client.com/logo.png');
      expect(result.whitelabel?.brandName).toBe('Acme Portal');
      expect(result.whitelabel?.accentColor).toBe('#10b981');
      expect(result.whitelabel?.themeMode).toBe('dark');
    });

    it('should throw ConflictException if custom domain is already registered to another workspace', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(mockSubWorkspace);
      mockWorkspaceModel.findOne.mockResolvedValue({ _id: 'other_workspace_999' });

      await expect(
        service.updateWhitelabelBranding('sub_ws_456', {
          customDomain: 'taken.domain.com',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('resolveBranding', () => {
    it('should fallback to parent agency branding if sub-account has no custom branding', async () => {
      mockWorkspaceModel.findById
        .mockResolvedValueOnce(mockSubWorkspace) // sub workspace look up
        .mockResolvedValueOnce(mockParentWorkspace); // parent agency look up

      const branding = await service.resolveBranding('sub_ws_456');

      expect(branding.isSubAccountFallback).toBe(true);
      expect(branding.logoUrl).toBe('https://agency.com/logo.png');
      expect(branding.parentAgencyName).toBe('Master Agency');
    });

    it('should preserve workspace themeMode and accentColor even when brandName/logoUrl/brandColor are unset', async () => {
      mockWorkspaceModel.findById.mockResolvedValueOnce({
        _id: 'ws_theme_only',
        name: 'Theme Only WS',
        whitelabel: {
          themeMode: 'dark',
          accentColor: '#10b981',
        },
      });

      const branding = await service.resolveBranding('ws_theme_only');
      expect(branding.themeMode).toBe('dark');
      expect(branding.accentColor).toBe('#10b981');
      expect(branding.brandName).toBe('Theme Only WS');
      expect(branding.isSubAccountFallback).toBe(false);
    });
  });

  describe('resolveByDomain', () => {
    it('should look up workspace details by custom domain name', async () => {
      mockWorkspaceModel.findOne.mockResolvedValue(mockParentWorkspace);
      mockWorkspaceModel.findById.mockResolvedValue(mockParentWorkspace);

      const res = await service.resolveByDomain('app.agency.com');

      expect(mockWorkspaceModel.findOne).toHaveBeenCalledWith({ 'whitelabel.customDomain': 'app.agency.com' });
      expect(res.workspaceName).toBe('Master Agency');
    });

    it('should throw NotFoundException if custom domain is unregistered', async () => {
      mockWorkspaceModel.findOne.mockResolvedValue(null);
      await expect(service.resolveByDomain('unknown.domain.com')).rejects.toThrow(NotFoundException);
    });
  });

  describe('verifyCustomDomainCname', () => {
    it('should verify CNAME DNS mapping in mock mode and update workspace', async () => {
      mockWorkspaceModel.findById.mockResolvedValue(mockSubWorkspace);

      const res = await service.verifyCustomDomainCname('sub_ws_456', 'cname.client.com');

      expect(res.success).toBe(true);
      expect(mockAuditLogModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'sub_ws_456',
          action: 'workspace.cname_verified',
        }),
      );
    });

    it('should reject unanchored evil domain CNAME and DNS lookup failure outside mock mode', async () => {
      process.env.MOCK_SERVICES = 'false';
      mockWorkspaceModel.findById.mockResolvedValue(mockSubWorkspace);
      const spy = jest.spyOn(dns.promises, 'resolveCname').mockResolvedValueOnce(['notifyiq.app.evil.com']);

      await expect(
        service.verifyCustomDomainCname('sub_ws_456', 'evil.client.com'),
      ).rejects.toThrow(BadRequestException);

      spy.mockRejectedValueOnce(new Error('ENOTFOUND'));
      await expect(
        service.verifyCustomDomainCname('sub_ws_456', 'fake.console.app'),
      ).rejects.toThrow(BadRequestException);
      spy.mockRestore();
    });
  });

  describe('getMembers', () => {
    it('should return workspace members without sensitive fields', async () => {
      const res = await service.getMembers('sub_ws_456');
      expect(res).toEqual([
        { _id: 'user_1', name: 'Alice Agent', email: 'alice@example.com', role: 'agent' },
      ]);
    });
  });

  describe('findById', () => {
    it('should return workspace by ID', async () => {
      mockWorkspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockSubWorkspace),
      });
      const res = await service.findById('sub_ws_456');
      expect(res).toBe(mockSubWorkspace);
    });

    it('should redact WABA secrets in getSanitizedWorkspace', async () => {
      mockWorkspaceModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: 'ws_sec',
          name: 'Secure WS',
          waba: {
            phoneNumberId: '123',
            accessToken: 'secret-token',
            webhookSecret: 'secret-wh',
            flowPrivateKey: 'secret-key',
          },
        }),
      });
      const res = await service.getSanitizedWorkspace('ws_sec');
      expect(res.waba.accessToken).toBeUndefined();
      expect(res.waba.webhookSecret).toBeUndefined();
      expect(res.waba.flowPrivateKey).toBeUndefined();
      expect(res.waba.hasAccessToken).toBe(true);
      expect(res.waba.hasFlowKey).toBe(true);
    });
  });
});
