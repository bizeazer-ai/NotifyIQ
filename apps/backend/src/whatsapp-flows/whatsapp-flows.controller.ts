import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  Headers,
  UseGuards,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard, RequireScopes } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';
import { verifyMetaSignature } from '../lib/utils/metaSignature.js';
import { WhatsappFlowsService } from './whatsapp-flows.service.js';
import {
  CreateWhatsappFlowDto,
  UpdateFlowAssetsDto,
  UpdateWhatsappFlowConfigDto,
  SendWhatsappFlowDto,
  SendBatchWhatsappFlowDto,
  TestFlowOperationDto,
  DynamicDataExchangeDto,
} from './dto/index.js';
import { FlowDecryptionException } from './flow-crypto.js';

interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
  body: any;
}

@Controller('api/whatsapp-flows')
export class WhatsappFlowsController {
  constructor(private readonly whatsappFlowsService: WhatsappFlowsService) {}

  @Post()
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async createFlow(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateWhatsappFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.createFlow(workspaceId, dto, userId);
    return {
      message: 'WhatsApp Flow created on Meta Graph API successfully',
      data,
    };
  }

  @Get()
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async listFlows(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listFlows(workspaceId);
    return {
      message: 'WhatsApp Flows retrieved successfully',
      data,
    };
  }

  @Post('sync')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async syncFromMeta(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.syncFromMeta(workspaceId);
    return {
      message: 'Synced WhatsApp Flows from Meta Graph API successfully',
      data,
    };
  }

  @Get('encryption/status')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async getEncryptionStatus(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.getEncryptionStatus(workspaceId);
    return {
      message: 'Dynamic Flow encryption status retrieved successfully',
      data,
    };
  }

  @Post('encryption/setup')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async setupEncryption(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.setupDynamicEncryption(workspaceId, userId);
    return {
      message: 'RSA-2048 encryption key generated and uploaded to Meta Cloud API successfully',
      data,
    };
  }

  @Get('submissions/all')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async listAllSubmissions(
    @Req() req: AuthenticatedRequest,
    @Query('flowId') flowId?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listSubmissions(workspaceId, flowId);
    return {
      message: 'WhatsApp Flow submissions retrieved successfully',
      data,
    };
  }

  @Get('dispatches')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async listAllDispatches(
    @Req() req: AuthenticatedRequest,
    @Query('flowId') flowId?: string,
    @Query('campaignId') campaignId?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listDispatches(workspaceId, flowId, campaignId);
    return {
      message: 'WhatsApp Flow dispatches retrieved successfully',
      data,
    };
  }

  @Post('test-operation')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async testOperation(
    @Req() req: AuthenticatedRequest,
    @Body() dto: TestFlowOperationDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.testOperation(workspaceId, dto);
    return {
      message: data.ok
        ? 'External flow operation test succeeded'
        : 'External flow operation test completed with error',
      data,
    };
  }

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async getFlow(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.getFlowById(workspaceId, id);
    return {
      message: 'WhatsApp Flow details retrieved successfully',
      data,
    };
  }

  @Put(':id/config')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async updateConfig(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateWhatsappFlowConfigDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.updateFlowConfig(workspaceId, id, dto, userId);
    return {
      message: 'WhatsApp Flow integration & routing config updated successfully',
      data,
    };
  }

  @Put(':id/assets')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async uploadAssets(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateFlowAssetsDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.uploadFlowAssets(workspaceId, id, dto, userId);
    return {
      message: 'Flow JSON assets uploaded to Meta successfully',
      data,
    };
  }

  @Post(':id/publish')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async publishFlow(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.publishFlow(workspaceId, id, userId);
    return {
      message: 'WhatsApp Flow published and live on Meta Cloud API',
      data,
    };
  }

  @Post(':id/clone')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async cloneFlow(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body('name') name?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const userId = req.user?.userId;
    const data = await this.whatsappFlowsService.cloneFlow(workspaceId, id, name, userId);
    return {
      message: 'WhatsApp Flow cloned into new editable DRAFT successfully',
      data,
    };
  }

  @Post(':id/send')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async sendFlow(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendWhatsappFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.dispatchFlow(workspaceId, id, dto);
    return {
      message: 'WhatsApp Flow dispatched successfully',
      data,
    };
  }

  @Post(':id/send-batch')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async sendFlowBatch(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendBatchWhatsappFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.dispatchFlowBatch(workspaceId, id, dto);
    return {
      message: `WhatsApp Flow batch dispatch completed (${data.sentCount}/${data.total} sent)`,
      data,
    };
  }

  @Post(':id/trigger')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async triggerFlow(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SendWhatsappFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.dispatchFlow(workspaceId, id, dto);
    return {
      message: 'WhatsApp Flow triggered successfully',
      data,
    };
  }

  @Post(':id/test-operation')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async testFlowOperation(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: TestFlowOperationDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.testOperation(workspaceId, dto, id);
    return {
      message: data.ok
        ? 'External flow operation test succeeded'
        : 'External flow operation test completed with error',
      data,
    };
  }

  @Get(':id/submissions')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async getFlowSubmissions(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listSubmissions(workspaceId, id);
    return {
      message: 'WhatsApp Flow submissions retrieved successfully',
      data,
    };
  }

  @Get(':id/dispatches')
  @UseGuards(AuthGuard, WorkspaceGuard)
  @RequireScopes('flows', 'read')
  async getFlowDispatches(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('campaignId') campaignId?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listDispatches(workspaceId, id, campaignId);
    return {
      message: 'WhatsApp Flow dispatches retrieved successfully',
      data,
    };
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async deleteFlow(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.deleteOrDeprecateFlow(workspaceId, id);
    return {
      message: `WhatsApp Flow ${data.action} successfully`,
      data,
    };
  }

  /**
   * Public Encrypted Data Exchange Endpoint invoked directly by Meta servers for Dynamic Flows.
   * Uses `@Res()` without passthrough so TransformInterceptor is bypassed and raw `text/plain`
   * base64 AES-GCM ciphertext is returned cleanly.
   */
  @Post('data-exchange/:workspaceId')
  async dataExchange(
    @Param('workspaceId') workspaceId: string,
    @Req() req: RequestWithRawBody,
    @Headers('x-hub-signature-256') signature: string,
    @Body() body: DynamicDataExchangeDto,
    @Res() res: Response,
  ) {
    const isMock = process.env.MOCK_SERVICES === 'true';
    if (!isMock) {
      if (!signature) {
        throw new UnauthorizedException('Missing X-Hub-Signature-256 header');
      }
      if (!req.rawBody) {
        throw new BadRequestException('Raw request body is required for signature verification');
      }
      if (!verifyMetaSignature(req.rawBody, signature)) {
        throw new UnauthorizedException('Invalid Meta signature');
      }
    }

    try {
      const encryptedResponse = await this.whatsappFlowsService.handleDynamicDataExchange(
        workspaceId,
        body,
      );
      return res.status(200).type('text/plain').send(encryptedResponse);
    } catch (err: any) {
      if (err instanceof FlowDecryptionException) {
        return res.status(err.statusCode).type('text/plain').send(err.message);
      }
      throw err;
    }
  }
}
