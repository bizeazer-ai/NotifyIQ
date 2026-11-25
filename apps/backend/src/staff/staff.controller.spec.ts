jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    RESEND_API_KEY: 'test-resend-key',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';

describe('StaffController', () => {
  let controller: StaffController;

  const mockStaffService = {
    getStaffAndInvitations: jest.fn().mockResolvedValue({ members: [], invitations: [] }),
    inviteStaff: jest.fn().mockResolvedValue({ email: 'new@example.com', role: 'agent' }),
    acceptInvitation: jest.fn().mockResolvedValue({
      message: 'Invitation accepted successfully.',
      user: { id: 'u1', name: 'User 1', email: 'new@example.com', role: 'agent' },
    }),
    updateStaffRole: jest.fn().mockResolvedValue({ id: 'u1', role: 'admin' }),
    removeStaffOrRevokeInvite: jest.fn().mockResolvedValue({ message: 'Removed', type: 'member' }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [StaffController],
      providers: [
        { provide: StaffService, useValue: mockStaffService },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceRolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<StaffController>(StaffController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getStaffList should return staff members and invitations for workspace', async () => {
    const req: any = { workspaceId: 'ws_123' };
    const res = await controller.getStaffList(req);

    expect(mockStaffService.getStaffAndInvitations).toHaveBeenCalledWith('ws_123');
    expect(res.data).toBeDefined();
  });

  it('inviteStaff should forward payload to staffService.inviteStaff', async () => {
    const req: any = { workspaceId: 'ws_123', user: { userId: 'u_owner_1' } };
    const dto: any = { email: 'new@example.com', role: 'agent' };

    const res = await controller.inviteStaff(req, dto);

    expect(mockStaffService.inviteStaff).toHaveBeenCalledWith('ws_123', 'u_owner_1', dto);
    expect(res.message).toContain('Invitation successfully sent');
  });

  it('acceptInvitation should forward token to staffService.acceptInvitation', async () => {
    const dto: any = { token: 'tok_123', name: 'New User', password: 'Password123!' };
    const res = await controller.acceptInvitation(dto);

    expect(mockStaffService.acceptInvitation).toHaveBeenCalledWith(dto);
    expect(res.data.email).toBe('new@example.com');
  });

  it('updateRole should forward role change to staffService.updateStaffRole', async () => {
    const req: any = { workspaceId: 'ws_123', user: { userId: 'u_owner_1', role: 'owner' } };
    const dto: any = { role: 'admin' };

    const res = await controller.updateRole(req, 'target_user_1', dto);

    expect(mockStaffService.updateStaffRole).toHaveBeenCalledWith(
      'ws_123',
      'u_owner_1',
      'owner',
      'target_user_1',
      'admin',
    );
    expect(res.data.role).toBe('admin');
  });

  it('removeStaff should forward delete request to staffService.removeStaffOrRevokeInvite', async () => {
    const req: any = { workspaceId: 'ws_123', user: { userId: 'u_owner_1', role: 'owner' } };

    const res = await controller.removeStaff(req, 'target_id_1');

    expect(mockStaffService.removeStaffOrRevokeInvite).toHaveBeenCalledWith(
      'ws_123',
      'u_owner_1',
      'owner',
      'target_id_1',
    );
    expect(res.data.type).toBe('member');
  });

  it('revokeInvitationAlias should route to removeStaffOrRevokeInvite with invite ID', async () => {
    const req: any = { workspaceId: 'ws_123', user: { userId: 'u_owner_1', role: 'owner' } };

    const res = await controller.revokeInvitationAlias(req, 'inv_id_456');

    expect(mockStaffService.removeStaffOrRevokeInvite).toHaveBeenCalledWith(
      'ws_123',
      'u_owner_1',
      'owner',
      'inv_id_456',
    );
    expect(res.data.type).toBe('member');
  });
});
