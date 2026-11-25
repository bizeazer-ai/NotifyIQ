import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { StaffService } from './staff.service.js';
import { InviteStaffDto, AcceptInvitationDto, UpdateStaffRoleDto } from './dto/index.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';

@Controller('api/staff')
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  /**
   * List all staff members and pending invitations for current workspace
   */
  @Get()
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent', 'viewer')
  async getStaffList(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.staffService.getStaffAndInvitations(workspaceId);
    return {
      message: 'Staff members and invitations retrieved successfully',
      data,
    };
  }

  /**
   * Invite a new team member to the workspace
   */
  @Post('invite')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async inviteStaff(@Req() req: AuthenticatedRequest, @Body() dto: InviteStaffDto) {
    const workspaceId = req.workspaceId as string;
    const actorUserId = req.user?.userId as string;
    const data = await this.staffService.inviteStaff(workspaceId, actorUserId, dto);
    return {
      message: `Invitation successfully sent to ${dto.email}`,
      data,
    };
  }

  /**
   * Accept an invitation using the cryptographic token (Public Endpoint)
   */
  @Post('accept-invite')
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(@Body() dto: AcceptInvitationDto) {
    const data = await this.staffService.acceptInvitation(dto);
    return {
      message: data.message,
      data: data.user,
    };
  }

  /**
   * Update the role of a staff member
   */
  @Patch(':id/role')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async updateRole(
    @Req() req: AuthenticatedRequest,
    @Param('id') targetUserId: string,
    @Body() dto: UpdateStaffRoleDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const actorUserId = req.user?.userId as string;
    const actorRole = req.user?.role as string;
    const data = await this.staffService.updateStaffRole(
      workspaceId,
      actorUserId,
      actorRole,
      targetUserId,
      dto.role,
    );
    return {
      message: `Staff member role updated to ${dto.role}`,
      data,
    };
  }

  /**
   * Revoke a pending invitation (Route alias for DELETE /api/staff/invitations/:id)
   */
  @Delete('invitations/:id')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async revokeInvitationAlias(@Req() req: AuthenticatedRequest, @Param('id') inviteId: string) {
    return this.removeStaff(req, inviteId);
  }

  /**
   * Remove a staff member or revoke a pending invitation
   */
  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  async removeStaff(@Req() req: AuthenticatedRequest, @Param('id') targetId: string) {
    const workspaceId = req.workspaceId as string;
    const actorUserId = req.user?.userId as string;
    const actorRole = req.user?.role as string;
    const data = await this.staffService.removeStaffOrRevokeInvite(
      workspaceId,
      actorUserId,
      actorRole,
      targetId,
    );
    return {
      message: data.message,
      data,
    };
  }
}
