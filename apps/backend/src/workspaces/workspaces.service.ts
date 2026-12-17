import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import dns from 'dns';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema.js';
import { User, UserDocument } from '../database/schemas/user.schema.js';
import { resolveWorkspaceBrandingDoc } from './branding.util.js';

@Injectable()
export class WorkspacesService {
  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) { }

  async getMembers(workspaceId: string) {
    const users = await this.userModel.find(
      { workspaceId },
      { passwordHash: 0, passwordResetToken: 0, emailVerificationToken: 0 }
    ).exec();
    return users.map((u) => ({
      _id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: u.role,
    }));
  }

  async findById(workspaceId: string) {
    const ws = await this.workspaceModel.findById(workspaceId).exec();
    if (!ws) throw new NotFoundException('Workspace not found');
    return ws;
  }

  async getSanitizedWorkspace(workspaceId: string) {
    const ws = await this.findById(workspaceId);
    const obj: any = typeof (ws as any).toObject === 'function' ? (ws as any).toObject() : { ...(ws as any) };
    if (obj.waba) {
      const { accessToken, webhookSecret, verifyToken, flowPrivateKey, flowPublicKey, ...safeWaba } = obj.waba;
      obj.waba = {
        ...safeWaba,
        hasAccessToken: Boolean(accessToken),
        hasFlowKey: Boolean(flowPrivateKey),
      };
    }
    return obj;
  }

  async getAutoReplySettings(workspaceId: string) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    return workspace.autoReplySettings || {
      enabled: false,
      systemPrompt: 'You are NotifyIQ AI assistant. Answer customer questions concisely and politely using only the provided knowledge base context.',
      confidenceThreshold: 0.70,
      fallbackToHuman: true,
      outOfHoursOnly: false,
      operatingHours: { enabled: false, timezone: 'Asia/Kolkata', workDays: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '18:00' },
      outOfHoursMessage: 'Thank you for reaching out! Our support team is currently offline. We will respond during business hours.',
    };
  }

  async updateAutoReplySettings(workspaceId: string, settings: any) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) throw new NotFoundException('Workspace not found');

    workspace.autoReplySettings = {
      ...workspace.autoReplySettings,
      ...settings,
    };

    workspace.markModified('autoReplySettings');
    await workspace.save();

    return workspace.autoReplySettings;
  }

  /**
   * Updates whitelabel branding properties for the active workspace
   */
  async updateWhitelabelBranding(
    workspaceId: string,
    dto: {
      brandName?: string;
      logoUrl?: string;
      faviconUrl?: string;
      brandColor?: string;
      accentColor?: string;
      themeMode?: 'light' | 'dark' | 'system';
      customCss?: string;
      customDomain?: string;
      supportUrl?: string;
      copyrightText?: string;
    },
  ): Promise<Workspace> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    if (!workspace.whitelabel) {
      workspace.whitelabel = {
        cnameTarget: 'console.notifyiq.app',
        domainStatus: 'unconfigured',
      };
    }

    if (dto.customDomain !== undefined) {
      const cleanDomain = dto.customDomain.toLowerCase().trim();
      if (cleanDomain) {
        // Enforce uniqueness across workspaces
        const collision = await this.workspaceModel.findOne({
          'whitelabel.customDomain': cleanDomain,
          _id: { $ne: workspaceId },
        });
        if (collision) {
          throw new ConflictException(`Domain "${cleanDomain}" is already registered to another workspace.`);
        }
        if (workspace.whitelabel.customDomain !== cleanDomain) {
          workspace.whitelabel.customDomain = cleanDomain;
          workspace.whitelabel.domainStatus = 'pending';
        }
      } else {
        workspace.whitelabel.customDomain = undefined;
        workspace.whitelabel.domainStatus = 'unconfigured';
      }
    }

    if (dto.brandName !== undefined) workspace.whitelabel.brandName = dto.brandName?.trim() || undefined;
    if (dto.logoUrl !== undefined) workspace.whitelabel.logoUrl = dto.logoUrl?.trim() || undefined;
    if (dto.faviconUrl !== undefined) workspace.whitelabel.faviconUrl = dto.faviconUrl?.trim() || undefined;
    if (dto.brandColor !== undefined) workspace.whitelabel.brandColor = dto.brandColor;
    if (dto.accentColor !== undefined) workspace.whitelabel.accentColor = dto.accentColor;
    if (dto.themeMode !== undefined) workspace.whitelabel.themeMode = dto.themeMode;
    if (dto.customCss !== undefined) workspace.whitelabel.customCss = dto.customCss;
    if (dto.supportUrl !== undefined) workspace.whitelabel.supportUrl = dto.supportUrl?.trim() || undefined;
    if (dto.copyrightText !== undefined) workspace.whitelabel.copyrightText = dto.copyrightText?.trim() || undefined;

    workspace.whitelabel.cnameTarget = 'console.notifyiq.app';

    workspace.markModified('whitelabel');
    await workspace.save();

    console.log(`[WorkspacesService] Updated whitelabel branding for workspace: ${workspaceId}`);
    return workspace;
  }

  /**
   * Resolves cascading whitelabel settings.
   */
  async resolveBranding(workspaceId: string): Promise<any> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return resolveWorkspaceBrandingDoc(workspace, this.workspaceModel);
  }

  /**
   * Resolves workspace details by custom domain.
   */
  async resolveByDomain(domain: string): Promise<any> {
    const cleanDomain = domain.toLowerCase().trim();
    const workspace = await this.workspaceModel.findOne({ 'whitelabel.customDomain': cleanDomain });
    if (!workspace) {
      throw new NotFoundException(`No workspace registered for domain: ${cleanDomain}`);
    }

    const branding = await this.resolveBranding(workspace._id.toString());
    return {
      workspaceId: workspace._id,
      workspaceName: workspace.name,
      slug: workspace.slug,
      branding,
    };
  }

  /**
   * Performs real-time CNAME verification checks against the target domain.
   * Target is console.notifyiq.app.
   * If valid, updates workspace's customDomain and domainStatus setting.
   */
  async verifyCustomDomainCname(
    workspaceId: string,
    domain: string,
  ): Promise<{
    success: boolean;
    domain: string;
    cnameTarget: string;
    cnameTargets: string[];
    status: string;
    verifiedAt?: Date;
  }> {
    const cleanDomain = domain.toLowerCase().trim();
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    // Verify uniqueness across workspaces
    const collision = await this.workspaceModel.findOne({
      'whitelabel.customDomain': cleanDomain,
      _id: { $ne: workspaceId },
    });
    if (collision) {
      throw new ConflictException(`Domain "${cleanDomain}" is already claimed by another workspace.`);
    }

    console.log(`[WorkspacesService] Verifying CNAME mapping for ${cleanDomain} (Workspace ${workspaceId})...`);

    const isMock = process.env.MOCK_SERVICES === 'true';
    let success = false;
    let resolvedCnames: string[] = [];

    if (!isMock) {
      try {
        resolvedCnames = await dns.promises.resolveCname(cleanDomain);
        const allowedTargets = new Set(['console.notifyiq.app', 'cname.notifyiq.app', 'notifyiq.app']);
        success = resolvedCnames.some((rawTarget) => {
          const target = rawTarget.toLowerCase().replace(/\.+$/, '');
          return allowedTargets.has(target) || target.endsWith('.notifyiq.app');
        });
      } catch (err: any) {
        console.warn(`[WorkspacesService] DNS CNAME resolution failed for ${cleanDomain}:`, err.message);
        success = false;
      }
    } else {
      success = true;
      resolvedCnames = ['console.notifyiq.app'];
    }

    if (success) {
      if (!workspace.whitelabel) workspace.whitelabel = {};
      const now = new Date();
      workspace.whitelabel.customDomain = cleanDomain;
      workspace.whitelabel.cnameTarget = 'console.notifyiq.app';
      workspace.whitelabel.domainStatus = 'verified';
      workspace.whitelabel.domainVerifiedAt = now;
      workspace.markModified('whitelabel');
      await workspace.save();

      await this.auditLogModel.create({
        workspaceId,
        action: 'workspace.cname_verified',
        resource: 'Workspace',
        resourceId: workspaceId,
        details: {
          customDomain: cleanDomain,
          target: 'console.notifyiq.app',
          resolvedCnames,
          status: 'success',
          verifiedAt: now,
        },
      });

      return {
        success: true,
        domain: cleanDomain,
        cnameTarget: 'console.notifyiq.app',
        cnameTargets: resolvedCnames,
        status: 'verified',
        verifiedAt: now,
      };
    } else {
      if (workspace.whitelabel) {
        workspace.whitelabel.domainStatus = 'failed';
        workspace.markModified('whitelabel');
        await workspace.save();
      }
      throw new BadRequestException(
        `CNAME validation failed for "${cleanDomain}". Resolved targets: [${resolvedCnames.join(', ') || 'None'}]. Please ensure a DNS CNAME record for "${cleanDomain}" points to "console.notifyiq.app" (DNS propagation can take 2-15 minutes).`,
      );
    }
  }
}
