import { Controller, Get, Post, Delete, Param, UseGuards, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ComplianceService } from './compliance.service.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';

@Controller('api/compliance')
@UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
export class ComplianceController {
  constructor(private readonly complianceService: ComplianceService) {}

  @Get('contacts')
  async getContacts(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const contacts = await this.complianceService.getContacts(workspaceId);
    
    return {
      message: 'Contacts retrieved successfully',
      data: contacts,
    };
  }

  @Delete('contacts/:contactId')
  @WorkspaceRoles('owner', 'admin')
  async deleteContact(
    @Req() req: AuthenticatedRequest,
    @Param('contactId') contactId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;

    const result = await this.complianceService.processContactDeletion(
      workspaceId,
      contactId,
      userId,
    );

    return {
      message: 'Contact and all associated communication history successfully erased in compliance with DPDP regulations',
      data: result,
    };
  }

  @Post('export')
  @WorkspaceRoles('owner', 'admin')
  async exportData(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;

    const result = await this.complianceService.generateExport(workspaceId, userId);

    return {
      message: 'Compliance data export archive compiled successfully. Link expires in 24 hours.',
      data: result,
    };
  }

  @Get('download/:fileName')
  @WorkspaceRoles('owner', 'admin')
  async downloadFile(
    @Req() req: AuthenticatedRequest,
    @Param('fileName') fileName: string,
    @Res() res: Response,
  ) {
    const workspaceId = req.workspaceId as string;
    const workspaceSlug = req.workspace?.slug;
    const { safeName, filePath } = await this.complianceService.resolveAuthorizedExportFile(
      workspaceId,
      fileName,
      workspaceSlug,
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

    return res.sendFile(filePath);
  }
}
