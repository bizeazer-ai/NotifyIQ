jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    RESEND_API_KEY: 'test-resend-key',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { StaffService } from './staff.service.js';
import { User } from '../database/schemas/user.schema.js';
import { Workspace } from '../database/schemas/workspace.schema.js';
import { StaffInvitation } from '../database/schemas/staff-invitation.schema.js';
import { EmailService } from '../email/email.service.js';

describe('StaffService', () => {
  let service: StaffService;

  const mockUser: any = {
    _id: 'user_agent_123',
    workspaceId: 'ws_123',
    name: 'Agent Smith',
    email: 'agent@example.com',
    role: 'agent',
    isEmailVerified: true,
    save: jest.fn().mockResolvedValue(true),
  };

  const mockOwnerUser: any = {
    _id: 'user_owner_123',
    workspaceId: 'ws_123',
    name: 'Owner Alice',
    email: 'alice@example.com',
    role: 'owner',
    isEmailVerified: true,
    save: jest.fn().mockResolvedValue(true),
  };

  const mockAdminUser: any = {
    _id: 'user_admin_123',
    workspaceId: 'ws_123',
    name: 'Admin Bob',
    email: 'bob@example.com',
    role: 'admin',
    isEmailVerified: true,
    save: jest.fn().mockResolvedValue(true),
  };

  const mockInvitation: any = {
    _id: 'inv_123',
    workspaceId: 'ws_123',
    email: 'newhire@example.com',
    role: 'agent',
    token: 'secure_crypto_token_hex_12345',
    status: 'pending',
    expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    invitedBy: 'user_owner_123',
    save: jest.fn().mockResolvedValue(true),
  };

  const mockUserModel: any = {
    find: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([mockOwnerUser, mockAdminUser, mockUser]),
        }),
      }),
    }),
    findOne: jest.fn(),
    findById: jest.fn(),
    countDocuments: jest.fn(),
    create: jest.fn(),
    deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
  };

  const mockWorkspaceModel: any = {
    findById: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue({ _id: 'ws_123', name: 'NotifyIQ HQ' }),
    }),
  };

  const mockInvitationModel: any = {
    find: jest.fn().mockReturnValue({
      populate: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([mockInvitation]),
        }),
      }),
    }),
    findOne: jest.fn(),
    create: jest.fn().mockResolvedValue(mockInvitation),
  };

  const mockEmailService: any = {
    sendStaffInvitationEmail: jest.fn().mockResolvedValue(true),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockInvitation.status = 'pending';
    mockInvitation.expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    mockUser.role = 'agent';

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StaffService,
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(Workspace.name), useValue: mockWorkspaceModel },
        { provide: getModelToken(StaffInvitation.name), useValue: mockInvitationModel },
        { provide: EmailService, useValue: mockEmailService },
      ],
    }).compile();

    service = module.get<StaffService>(StaffService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getStaffAndInvitations', () => {
    it('should retrieve members and mark expired pending invitations', async () => {
      const expiredInvite = {
        _id: 'inv_exp',
        status: 'pending',
        expiresAt: new Date(Date.now() - 1000), // In the past
      };
      mockInvitationModel.find.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue([expiredInvite]),
          }),
        }),
      });

      const result = await service.getStaffAndInvitations('ws_123');

      expect(result.members).toHaveLength(3);
      expect(result.invitations).toHaveLength(1);
      expect(result.invitations[0].status).toBe('expired');
    });
  });

  describe('inviteStaff', () => {
    it('should throw ConflictException if user is already a member of workspace', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(mockUser);

      await expect(
        service.inviteStaff('ws_123', 'user_owner_123', {
          email: 'agent@example.com',
          role: 'agent',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw ConflictException if an active invitation is already pending', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(null); // Not a member
      mockInvitationModel.findOne.mockResolvedValueOnce(mockInvitation); // Pending invite exists

      await expect(
        service.inviteStaff('ws_123', 'user_owner_123', {
          email: 'newhire@example.com',
          role: 'agent',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should create invitation and send invitation email when valid', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(null);
      mockInvitationModel.findOne.mockResolvedValueOnce(null);
      mockUserModel.findById.mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue(mockOwnerUser),
      });

      const result = await service.inviteStaff('ws_123', 'user_owner_123', {
        email: 'newhire@example.com',
        role: 'agent',
      });

      expect(mockInvitationModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
          email: 'newhire@example.com',
          role: 'agent',
          status: 'pending',
        }),
      );

      expect(mockEmailService.sendStaffInvitationEmail).toHaveBeenCalledWith(
        'newhire@example.com',
        'NotifyIQ HQ',
        'Owner Alice',
        'agent',
        expect.any(String),
      );

      expect(result.email).toBe('newhire@example.com');
    });
  });

  describe('acceptInvitation', () => {
    it('should throw NotFoundException if token does not exist', async () => {
      mockInvitationModel.findOne.mockResolvedValueOnce(null);

      await expect(
        service.acceptInvitation({
          token: 'invalid_token',
          name: 'New Person',
          password: 'Password123!',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if invitation status is already accepted or revoked', async () => {
      mockInvitation.status = 'accepted';
      mockInvitationModel.findOne.mockResolvedValueOnce(mockInvitation);

      await expect(
        service.acceptInvitation({
          token: 'used_token',
          name: 'New Person',
          password: 'Password123!',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException and mark expired if expiresAt is in the past', async () => {
      mockInvitation.expiresAt = new Date(Date.now() - 10000);
      mockInvitationModel.findOne.mockResolvedValueOnce(mockInvitation);

      await expect(
        service.acceptInvitation({
          token: 'expired_token',
          name: 'New Person',
          password: 'Password123!',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockInvitation.status).toBe('expired');
      expect(mockInvitation.save).toHaveBeenCalled();
    });

    it('should create new user and mark invitation accepted upon valid token', async () => {
      mockInvitationModel.findOne.mockResolvedValueOnce(mockInvitation);
      mockUserModel.findOne.mockResolvedValueOnce(null); // No existing account
      mockUserModel.create.mockResolvedValueOnce({
        _id: 'user_created_123',
        name: 'New Colleague',
        email: 'newhire@example.com',
        role: 'agent',
      });

      const result = await service.acceptInvitation({
        token: 'secure_crypto_token_hex_12345',
        name: 'New Colleague',
        password: 'Password123!',
      });

      expect(mockUserModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceId: 'ws_123',
          email: 'newhire@example.com',
          role: 'agent',
          isEmailVerified: true,
        }),
      );

      expect(mockInvitation.status).toBe('accepted');
      expect(mockInvitation.save).toHaveBeenCalled();
      expect(result.user.email).toBe('newhire@example.com');
    });
  });

  describe('updateStaffRole', () => {
    it('should throw ForbiddenException if actor is an agent or viewer', async () => {
      await expect(
        service.updateStaffRole('ws_123', 'user_agent_123', 'agent', 'target_user', 'admin'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if admin attempts to promote someone to owner', async () => {
      await expect(
        service.updateStaffRole('ws_123', 'user_admin_123', 'admin', 'target_user', 'owner'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw BadRequestException if attempting to demote the sole workspace owner', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(mockOwnerUser);
      mockUserModel.countDocuments.mockResolvedValueOnce(1); // Only 1 owner

      await expect(
        service.updateStaffRole('ws_123', 'user_owner_123', 'owner', 'user_owner_123', 'admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully update role when invoked by workspace owner', async () => {
      mockUserModel.findOne.mockResolvedValueOnce(mockUser);

      const result = await service.updateStaffRole(
        'ws_123',
        'user_owner_123',
        'owner',
        'user_agent_123',
        'admin',
      );

      expect(mockUser.role).toBe('admin');
      expect(mockUser.save).toHaveBeenCalled();
      expect(result.role).toBe('admin');
    });
  });

  describe('removeStaffOrRevokeInvite', () => {
    it('should throw ForbiddenException if actor is not an owner or admin', async () => {
      await expect(
        service.removeStaffOrRevokeInvite('ws_123', 'user_agent_123', 'agent', 'target_id'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should revoke invitation if target is a pending invitation', async () => {
      mockInvitationModel.findOne.mockResolvedValueOnce(mockInvitation);

      const result = await service.removeStaffOrRevokeInvite(
        'ws_123',
        'user_admin_123',
        'admin',
        'inv_123',
      );

      expect(mockInvitation.status).toBe('revoked');
      expect(mockInvitation.save).toHaveBeenCalled();
      expect(result.type).toBe('invitation');
    });

    it('should throw BadRequestException if attempting to remove workspace owner', async () => {
      mockInvitationModel.findOne.mockResolvedValueOnce(null); // Not an invitation
      mockUserModel.findOne.mockResolvedValueOnce(mockOwnerUser);

      await expect(
        service.removeStaffOrRevokeInvite('ws_123', 'user_admin_123', 'admin', 'user_owner_123'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should remove staff member if target is regular agent', async () => {
      mockInvitationModel.findOne.mockResolvedValueOnce(null);
      mockUserModel.findOne.mockResolvedValueOnce(mockUser);

      const result = await service.removeStaffOrRevokeInvite(
        'ws_123',
        'user_admin_123',
        'admin',
        'user_agent_123',
      );

      expect(mockUserModel.deleteOne).toHaveBeenCalledWith({
        _id: 'user_agent_123',
        workspaceId: 'ws_123',
      });
      expect(result.type).toBe('user');
    });
  });
});
