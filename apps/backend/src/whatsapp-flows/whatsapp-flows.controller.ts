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
import { AuthGuard, WorkspaceGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { verifyMetaSignature } from '../lib/utils/metaSignature.js';
import { WhatsappFlowsService } from './whatsapp-flows.service.js';
import {
  CreateWhatsappFlowDto,
  UpdateFlowAssetsDto,
  SendWhatsappFlowDto,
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
  @UseGuards(AuthGuard, WorkspaceGuard)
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
  async listFlows(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.listFlows(workspaceId);
    return {
      message: 'WhatsApp Flows retrieved successfully',
      data,
    };
  }

  @Post('sync')
  @UseGuards(AuthGuard, WorkspaceGuard)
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
  async getEncryptionStatus(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.getEncryptionStatus(workspaceId);
    return {
      message: 'Dynamic Flow encryption status retrieved successfully',
      data,
    };
  }

  @Post('encryption/setup')
  @UseGuards(AuthGuard, WorkspaceGuard)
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

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getFlow(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const workspaceId = req.workspaceId as string;
    const data = await this.whatsappFlowsService.getFlowById(workspaceId, id);
    return {
      message: 'WhatsApp Flow details retrieved successfully',
      data,
    };
  }

  @Put(':id/assets')
  @UseGuards(AuthGuard, WorkspaceGuard)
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
  @UseGuards(AuthGuard, WorkspaceGuard)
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
  @UseGuards(AuthGuard, WorkspaceGuard)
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
  @UseGuards(AuthGuard, WorkspaceGuard)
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

  @Get(':id/submissions')
  @UseGuards(AuthGuard, WorkspaceGuard)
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

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceGuard)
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

