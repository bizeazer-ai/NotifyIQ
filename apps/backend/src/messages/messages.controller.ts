import {
  Controller,
  Post,
  Delete,
  Body,
  UseGuards,
  Req,
  Get,
  Param,
  Patch,
  Res,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  UseInterceptors,
  UploadedFile,
  Query,
  Optional,
} from '@nestjs/common';
import type { Response } from 'express';
import path from 'path';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { MessagesService } from './messages.service.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';
import { QueueService } from '../queues/queue.service.js';
import { SendMessageDto, SendMediaDto, SendTemplateDto, SendInteractiveFlowDto, LaunchCampaignDto } from './dto/index.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';

const ALLOWED_MIME_TYPES = new Set([
  // Images (Meta max: 5MB)
  'image/jpeg',
  'image/png',
  'image/webp',
  // Audio (Meta max: 16MB)
  'audio/aac',
  'audio/mp4',
  'audio/mpeg',
  'audio/amr',
  'audio/ogg',
  'audio/wav',
  // Video (Meta max: 16MB)
  'video/mp4',
  'video/3gpp',
  // Documents (Platform safe max: 25MB)
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

@Controller('api/messages')
export class MessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly queueService: QueueService,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
  ) {}

  private assertApiKeyScope(req: AuthenticatedRequest, requiredScope: 'send' | 'read' | 'webhook') {
    if (!req.apiKey) return;
    const scopes = req.apiKey.scopes || [];
    if (scopes.includes('all') || scopes.includes(requiredScope)) return;
    throw new ForbiddenException(`API Key lacks required '${requiredScope}' scope`);
  }

  private assertMediaSizeWithinWhatsAppLimits(mimeType: string, sizeBytes: number) {
    const mime = (mimeType || '').toLowerCase();
    if (mime.startsWith('image/') && sizeBytes > 5 * 1024 * 1024) {
      throw new BadRequestException('Image exceeds WhatsApp Cloud API limit of 5MB. Please compress the image.');
    }
    if ((mime.startsWith('audio/') || mime.startsWith('video/')) && sizeBytes > 16 * 1024 * 1024) {
      throw new BadRequestException('Audio/Video exceeds WhatsApp Cloud API limit of 16MB.');
    }
    if (sizeBytes > 25 * 1024 * 1024) {
      throw new BadRequestException('Document exceeds maximum limit of 25MB.');
    }
  }

  @Get('storage')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getStorageSummary(@Req() req: AuthenticatedRequest) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    if (!this.subscriptionLockService || typeof this.subscriptionLockService.getStorageSummary !== 'function') {
      return {
        message: 'Workspace storage summary retrieved successfully',
        data: {
          usedBytes: 0,
          reservedBytes: 0,
          limitBytes: 100 * 1024 * 1024,
          remainingBytes: 100 * 1024 * 1024,
          percentage: 0,
          plan: 'free',
          planName: 'Free Starter',
          isOverridden: false,
        },
      };
    }

    const summary = await this.subscriptionLockService.getStorageSummary(workspaceId);
    return {
      message: 'Workspace storage summary retrieved successfully',
      data: summary,
    };
  }

  @Post('send')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async sendMessage(
    @Req() req: AuthenticatedRequest,
    @Body() body: SendMessageDto,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const message = await this.messagesService.sendTextMessage(workspaceId, body);
    
    return {
      message: 'Message sent successfully',
      data: message,
    };
  }

  @Post('send-media')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async sendMediaMessage(
    @Req() req: AuthenticatedRequest,
    @Body() body: SendMediaDto,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const message = await this.messagesService.sendMediaMessage(workspaceId, body);

    return {
      message: 'Media message dispatched successfully',
      data: message,
    };
  }

  @Post('send-template')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async sendTemplateMessage(
    @Req() req: AuthenticatedRequest,
    @Body() body: SendTemplateDto,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const message = await this.messagesService.sendTemplateMessage(workspaceId, body);

    return {
      message: 'Template message dispatched successfully',
      data: message,
    };
  }

  @Post('send-flow')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async sendInteractiveFlowMessage(
    @Req() req: AuthenticatedRequest,
    @Body() body: SendInteractiveFlowDto,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const message = await this.messagesService.sendInteractiveFlowMessage(workspaceId, body);

    return {
      message: 'Interactive WhatsApp Flow dispatched successfully',
      data: message,
    };
  }

  @Post('upload')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 25 * 1024 * 1024, // 25 MB max document ceiling
      },
      fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.has((file.mimetype || '').toLowerCase())) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              `Unsupported file format: ${file.mimetype}. WhatsApp allows JPEG, PNG, WebP, MP4, 3GPP, AAC, MP3, OGG, PDF, Word, Excel, PPT, and TXT.`,
            ),
            false,
          );
        }
      },
    }),
  )
  async uploadMedia(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { fileData?: string; filename?: string; mimeType?: string },
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;

    // 1. Multipart Form Data upload (in-memory buffer -> Cloudflare R2 + Meta Cloud API)
    if (file && file.buffer) {
      const mime = (file.mimetype || '').toLowerCase();
      this.assertMediaSizeWithinWhatsAppLimits(mime, file.size ?? file.buffer.length);

      const uploaded = await this.messagesService.uploadMediaBuffer(
        workspaceId,
        file.buffer,
        file.originalname,
        file.mimetype,
      );

      return {
        message: 'Media uploaded to Cloudflare R2 and Meta Cloud successfully',
        data: uploaded,
      };
    }

    // 2. Fallback for base64 JSON payloads -> Cloudflare R2 + Meta Cloud API
    if (body?.fileData) {
      const matches = body.fileData.match(/^data:([A-Za-z-+/]+);base64,(.+)$/);
      let mimeType = (body.mimeType || 'application/octet-stream').toLowerCase();
      const base64Data = matches && matches.length === 3 ? matches[2] : body.fileData;
      if (matches && matches.length === 3) {
        mimeType = matches[1].toLowerCase();
      }

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        throw new BadRequestException(`Unsupported file format: ${mimeType}`);
      }

      const buffer = Buffer.from(base64Data, 'base64');
      this.assertMediaSizeWithinWhatsAppLimits(mimeType, buffer.length);

      const uploaded = await this.messagesService.uploadMediaBuffer(
        workspaceId,
        buffer,
        body.filename || 'attachment',
        mimeType,
      );

      return {
        message: 'Media uploaded to Cloudflare R2 and Meta Cloud successfully',
        data: uploaded,
      };
    }

    throw new BadRequestException('No file or media payload provided');
  }

  @Delete('media')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async deleteMedia(
    @Req() req: AuthenticatedRequest,
    @Query('key') key: string,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    if (!key) {
      throw new BadRequestException('Media storage key query parameter is required');
    }
    const result = await this.messagesService.deleteMediaByKey(workspaceId, key);
    return {
      message: 'Media deleted from R2 and workspace storage quota updated',
      data: result,
    };
  }

  @Get('media/signed/:mediaId')
  async getSignedProxyMedia(
    @Param('mediaId') mediaId: string,
    @Query('ws') ws: string | undefined,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
    @Query('key') key: string | undefined,
    @Res() res: Response,
  ) {
    const verified = this.messagesService.verifySignedMediaToken({
      workspaceId: ws,
      mediaId,
      key,
      exp,
      sig,
    });
    const mediaStream = await this.messagesService.getMediaDownloadStream(
      verified.workspaceId,
      mediaId,
      verified.key,
    );
    res.setHeader('Content-Type', mediaStream.contentType);
    if (mediaStream.contentLength !== undefined) {
      res.setHeader('Content-Length', String(mediaStream.contentLength));
    }
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return mediaStream.stream.pipe(res);
  }

  @Get('media/file/:filename')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getMediaFile(
    @Req() req: AuthenticatedRequest,
    @Param('filename') filename: string,
    @Query('key') key: string | undefined,
    @Res() res: Response,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const safeFilename = path.basename(filename);
    const mediaStream = await this.messagesService.getMediaDownloadStream(
      workspaceId,
      safeFilename,
      key,
    );
    res.setHeader('Content-Type', mediaStream.contentType);
    if (mediaStream.contentLength !== undefined) {
      res.setHeader('Content-Length', String(mediaStream.contentLength));
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return mediaStream.stream.pipe(res);
  }

  @Get('media/:mediaId/signed-url')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getMediaSignedUrl(
    @Req() req: AuthenticatedRequest,
    @Param('mediaId') mediaId: string,
    @Query('key') key?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const signed = await this.messagesService.getMediaSignedUrl(workspaceId, mediaId, key);
    return {
      message: 'Signed media URL generated successfully',
      data: signed,
    };
  }

  @Get('media/:mediaId')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getProxyMedia(
    @Req() req: AuthenticatedRequest,
    @Param('mediaId') mediaId: string,
    @Query('key') key: string | undefined,
    @Res() res: Response,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const mediaStream = await this.messagesService.getMediaDownloadStream(workspaceId, mediaId, key);
    res.setHeader('Content-Type', mediaStream.contentType);
    if (mediaStream.contentLength !== undefined) {
      res.setHeader('Content-Length', String(mediaStream.contentLength));
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return mediaStream.stream.pipe(res);
  }

  @Get('conversations')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getConversations(@Req() req: AuthenticatedRequest) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const conversations = await this.messagesService.getConversations(workspaceId);
    
    return {
      message: 'Conversations retrieved successfully',
      data: conversations,
    };
  }

  @Get('history/:conversationId')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getMessageHistory(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') conversationId: string,
    @Query('limit') limitStr?: string,
    @Query('before') before?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const limit = limitStr ? parseInt(limitStr, 10) : 20;
    const messages = await this.messagesService.getMessageHistory(workspaceId, conversationId, limit, before);
    
    return {
      message: 'Messages retrieved successfully',
      data: messages,
      hasMore: messages.length === limit,
    };
  }

  @Post('campaigns/launch')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async launchCampaign(
    @Req() req: AuthenticatedRequest,
    @Body() body: LaunchCampaignDto,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    if (this.subscriptionLockService) {
      if (req.apiKey) {
        await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.API_KEYS);
      }
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.BROADCASTING);
    }
    const result = await this.messagesService.launchCampaign(workspaceId, body, {
      triggeredBy: req.apiKey ? 'api_key' : 'dashboard',
      apiKeyId: req.apiKey?.id || null,
    });

    return {
      message: 'Campaign queued for high-throughput broadcast successfully',
      data: result,
    };
  }

  @Post('campaign')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async launchCampaignSingularAlias(
    @Req() req: AuthenticatedRequest,
    @Body() body: LaunchCampaignDto,
  ) {
    return this.launchCampaign(req, body);
  }

  @Post('campaigns')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async launchCampaignAlias(
    @Req() req: AuthenticatedRequest,
    @Body() body: LaunchCampaignDto,
  ) {
    return this.launchCampaign(req, body);
  }

  @Get('campaigns')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async listCampaigns(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: string,
    @Query('campaignMode') campaignMode?: string,
    @Query('flowId') flowId?: string,
    @Query('whatsappFlowId') whatsappFlowId?: string,
    @Query('limit') limitStr?: string,
    @Query('page') pageStr?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    if (req.apiKey && this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.API_KEYS);
    }
    const result = await this.messagesService.listCampaigns(workspaceId, {
      status,
      campaignMode,
      flowId,
      whatsappFlowId,
      limit: limitStr ? parseInt(limitStr, 10) : undefined,
      page: pageStr ? parseInt(pageStr, 10) : undefined,
    });

    return {
      message: 'Campaigns retrieved successfully',
      data: result.campaigns,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
      },
    };
  }

  @Post('campaigns/:campaignId/cancel')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async cancelCampaign(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const data = await this.messagesService.cancelCampaign(workspaceId, campaignId);
    return {
      message: 'Campaign cancelled successfully',
      data,
    };
  }

  @Get('campaigns/stats')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getCampaignStats(@Req() req: AuthenticatedRequest) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const stats = await this.messagesService.getCampaignStats(workspaceId);
    
    return {
      message: 'Campaign statistics retrieved successfully',
      data: stats,
    };
  }

  @Get('campaigns/sessions')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getAllCampaignSessions(
    @Req() req: AuthenticatedRequest,
    @Query('campaignId') campaignId?: string,
    @Query('status') status?: string,
    @Query('contactPhone') contactPhone?: string,
    @Query('limit') limitStr?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const sessions = await this.messagesService.getCampaignSessions(workspaceId, campaignId, {
      status,
      contactPhone,
      limit: limitStr ? parseInt(limitStr, 10) : undefined,
    });

    return {
      message: 'Campaign flow sessions retrieved successfully',
      data: sessions,
    };
  }

  @Get('campaigns/:campaignId')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getCampaignDetails(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const campaign = await this.messagesService.getCampaignById(workspaceId, campaignId);

    return {
      message: 'Campaign details retrieved successfully',
      data: campaign,
    };
  }

  @Get('campaigns/:campaignId/sessions')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getCampaignSessions(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
    @Query('status') status?: string,
    @Query('contactPhone') contactPhone?: string,
    @Query('limit') limitStr?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    const sessions = await this.messagesService.getCampaignSessions(workspaceId, campaignId, {
      status,
      contactPhone,
      limit: limitStr ? parseInt(limitStr, 10) : undefined,
    });

    return {
      message: 'Campaign flow sessions retrieved successfully',
      data: sessions,
    };
  }

  @Get('campaigns/:campaignId/flow-submissions')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getCampaignFlowSubmissions(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
    @Query('status') status?: string,
    @Query('limit') limitStr?: string,
  ) {
    this.assertApiKeyScope(req, 'read');
    const workspaceId = req.workspaceId as string;
    if (req.apiKey && this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.API_KEYS);
    }
    const result = await this.messagesService.getCampaignFlowSubmissions(workspaceId, campaignId, {
      status,
      limit: limitStr ? parseInt(limitStr, 10) : undefined,
    });

    return {
      message: 'Campaign WhatsApp Flow submissions retrieved successfully',
      data: result,
    };
  }

  @Post('conversations/:id/toggle-ai')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async toggleAi(
    @Req() req: AuthenticatedRequest,
    @Param('id') conversationId: string,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const result = await this.messagesService.toggleAi(workspaceId, conversationId);
    return {
      message: result.isHumanTakeover ? 'AI auto-reply paused. Human takeover active.' : 'AI auto-reply resumed. Bot active.',
      data: result,
    };
  }

  @Post('conversations/:id/assign')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async assignConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id') conversationId: string,
    @Body('staffId') staffId: string | null,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const conv = await this.messagesService.assignConversation(workspaceId, conversationId, staffId);
    return {
      message: 'Conversation assignment updated',
      data: conv,
    };
  }

  @Patch('conversations/:id/status')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') conversationId: string,
    @Body('status') status: string,
  ) {
    this.assertApiKeyScope(req, 'send');
    const workspaceId = req.workspaceId as string;
    const conv = await this.messagesService.updateConversationStatus(workspaceId, conversationId, status);
    return {
      message: 'Conversation status updated',
      data: conv,
    };
  }
}

