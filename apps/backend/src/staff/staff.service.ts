import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { User, UserDocument } from '../database/schemas/user.schema.js';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import {
  StaffInvitation,
  StaffInvitationDocument,
} from '../database/schemas/staff-invitation.schema.js';
import { EmailService } from '../email/email.service.js';
import { InviteStaffDto, AcceptInvitationDto, UpdateStaffRoleDto } from './dto/index.js';

@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(StaffInvitation.name)
    private readonly invitationModel: Model<StaffInvitationDocument>,
    private readonly emailService: EmailService,
  ) {}

  /**
   * Retrieves all active staff members and invitations for a workspace
   */
  async getStaffAndInvitations(workspaceId: string) {
    const [members, invitations] = await Promise.all([
      this.userModel
        .find({ workspaceId })
        .select('-passwordHash -passwordResetToken -passwordResetExpires -emailVerificationToken')
        .sort({ role: 1, createdAt: 1 })
        .lean(),
      this.invitationModel
        .find({ workspaceId, status: { $in: ['pending', 'expired'] } })
        .populate('invitedBy', 'name email')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    // Check for any expired pending invitations and update their status
    const now = new Date();
    const updatedInvitations = invitations.map((inv) => {
      if (inv.status === 'pending' && inv.expiresAt && new Date(inv.expiresAt) < now) {
        inv.status = 'expired';
      }
      return inv;
    });

    return {
      members,
      invitations: updatedInvitations,
    };
  }

  /**
   * Invites a new team member to the workspace
   */
  async inviteStaff(workspaceId: string, invitedByUserId: string, dto: InviteStaffDto) {
    const emailLower = dto.email.trim().toLowerCase();

    // 1. Verify user is not already a member of this workspace
    const existingMember = await this.userModel.findOne({
      workspaceId,
      email: emailLower,
    });
    if (existingMember) {
      throw new ConflictException(`User with email "${emailLower}" is already a member of this workspace.`);
    }

    // 2. Check if an active invitation is already pending
    const existingPending = await this.invitationModel.findOne({
      workspaceId,
      email: emailLower,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    });
    if (existingPending) {
      throw new ConflictException(
        `An active invitation is already pending for "${emailLower}". Revoke it first or wait for expiration.`,
      );
    }

    // 3. Generate single-use invitation token (valid for 7 days)
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [workspace, inviter] = await Promise.all([
      this.workspaceModel.findById(workspaceId).lean(),
      this.userModel.findById(invitedByUserId).lean(),
    ]);

    const invitation = await this.invitationModel.create({
      workspaceId,
      email: emailLower,
      role: dto.role,
      token,
      status: 'pending',
      expiresAt,
      invitedBy: invitedByUserId,
    });

    // 4. Send invitation email
    await this.emailService.sendStaffInvitationEmail(
      emailLower,
      workspace?.name || 'Workspace',
      inviter?.name || 'A team administrator',
      dto.role,
      token,
    );

    this.logger.log(`Staff invitation sent to ${emailLower} for workspace ${workspaceId} as ${dto.role}`);

    return {
      _id: invitation._id.toString(),
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: (invitation as any).createdAt,
    };
  }

  /**
   * Accepts a staff invitation and registers/links the user
   */
  async acceptInvitation(dto: AcceptInvitationDto) {
    const token = dto.token.trim();

    const invitation = await this.invitationModel.findOne({ token });
    if (!invitation) {
      throw new NotFoundException('Invitation token is invalid or does not exist.');
    }

    if (invitation.status !== 'pending') {
      throw new BadRequestException(
        `This invitation has already been ${invitation.status} and cannot be reused.`,
      );
    }

    if (invitation.expiresAt && new Date(invitation.expiresAt) < new Date()) {
      invitation.status = 'expired';
      await invitation.save();
      throw new BadRequestException('This invitation has expired. Please ask your administrator to send a new invite.');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const workspaceId = invitation.workspaceId.toString();
    const emailLower = invitation.email.toLowerCase();

    // Check if user account already exists in this workspace
    let user = await this.userModel.findOne({ workspaceId, email: emailLower });

    if (user) {
      user.name = dto.name.trim();
      user.passwordHash = passwordHash;
      user.role = invitation.role;
      user.isEmailVerified = true;
      await user.save();
    } else {
      user = await this.userModel.create({
        workspaceId,
        name: dto.name.trim(),
        email: emailLower,
        passwordHash,
        role: invitation.role,
        isEmailVerified: true,
      });
    }

    // Mark invitation as accepted
    invitation.status = 'accepted';
    await invitation.save();

    this.logger.log(`Invitation accepted by ${emailLower} for workspace ${workspaceId} with role ${invitation.role}`);

    return {
      message: 'Invitation accepted successfully. You may now log in to NotifyIQ.',
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        workspaceId,
      },
    };
  }

  /**
   * Modifies the role of a staff member
   */
  async updateStaffRole(
    workspaceId: string,
    actorUserId: string,
    actorRole: string,
    targetUserId: string,
    newRole: 'owner' | 'admin' | 'agent' | 'viewer',
  ) {
    const cleanActorRole = (actorRole || '').toLowerCase();

    // Only owner or admin can update roles
    if (cleanActorRole !== 'owner' && cleanActorRole !== 'admin') {
      throw new ForbiddenException('Insufficient permissions to change staff roles.');
    }

    // Only owners can grant or revoke the owner role
    if (newRole === 'owner' && cleanActorRole !== 'owner') {
      throw new ForbiddenException('Only workspace owners can promote members to owner.');
    }

    const targetUser = await this.userModel.findOne({ _id: targetUserId, workspaceId });
    if (!targetUser) {
      throw new NotFoundException('Staff member not found in this workspace.');
    }

    // Cannot demote an owner unless you are an owner, and there must remain at least one owner
    if (targetUser.role === 'owner' && newRole !== 'owner') {
      if (cleanActorRole !== 'owner') {
        throw new ForbiddenException('Only workspace owners can modify owner roles.');
      }
      const ownerCount = await this.userModel.countDocuments({ workspaceId, role: 'owner' });
      if (ownerCount <= 1) {
        throw new BadRequestException('Cannot demote the sole workspace owner. Designate another owner first.');
      }
    }

    // Admins cannot change roles of other admins (only owners can)
    if (targetUser.role === 'admin' && cleanActorRole === 'admin' && actorUserId !== targetUserId) {
      throw new ForbiddenException('Administrators cannot change roles of peer administrators.');
    }

    targetUser.role = newRole;
    await targetUser.save();

    this.logger.log(`Staff role updated for ${targetUser.email} in workspace ${workspaceId} to ${newRole}`);

    return {
      id: targetUser._id.toString(),
      name: targetUser.name,
      email: targetUser.email,
      role: targetUser.role,
      workspaceId,
    };
  }

  /**
   * Removes a staff member or revokes a pending invitation
   */
  async removeStaffOrRevokeInvite(
    workspaceId: string,
    actorUserId: string,
    actorRole: string,
    targetId: string,
  ) {
    const cleanActorRole = (actorRole || '').toLowerCase();

    if (cleanActorRole !== 'owner' && cleanActorRole !== 'admin') {
      throw new ForbiddenException('Insufficient permissions to remove staff or revoke invitations.');
    }

    // 1. Check if targetId is an invitation
    const invitation = await this.invitationModel.findOne({ _id: targetId, workspaceId });
    if (invitation) {
      invitation.status = 'revoked';
      await invitation.save();
      this.logger.log(`Invitation ${targetId} revoked for workspace ${workspaceId}`);
      return {
        message: 'Staff invitation has been revoked.',
        type: 'invitation',
        id: targetId,
      };
    }

    // 2. Check if targetId is an active User
    const user = await this.userModel.findOne({ _id: targetId, workspaceId });
    if (!user) {
      throw new NotFoundException('Staff member or invitation not found in this workspace.');
    }

    if (user.role === 'owner') {
      throw new BadRequestException('Workspace owners cannot be removed from the workspace.');
    }

    if (user.role === 'admin' && cleanActorRole !== 'owner' && actorUserId !== targetId) {
      throw new ForbiddenException('Only workspace owners can remove administrators.');
    }

    await this.userModel.deleteOne({ _id: targetId, workspaceId });
    this.logger.log(`Staff member ${user.email} removed from workspace ${workspaceId}`);

    return {
      message: `Staff member ${user.name || user.email} has been removed from the workspace.`,
      type: 'user',
      id: targetId,
    };
  }
}
