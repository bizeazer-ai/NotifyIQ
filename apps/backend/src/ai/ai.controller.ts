import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Req,
  Res,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import path from 'node:path';
import { SuggestionsService } from './suggestions.service.js';
import { RagService } from './rag.service.js';
import { AiUsageService } from './ai-usage.service.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';
import { SubscriptionLockService } from '../common/services/subscription-lock.service.js';

const ALLOWED_KB_EXTENSIONS = new Set(['.pdf', '.docx', '.doc', '.yaml', '.yml', '.json', '.csv', '.txt']);

@Controller('api/ai')
export class AiController {
  constructor(
    private readonly suggestionsService: SuggestionsService,
    private readonly ragService: RagService,
    private readonly aiUsageService: AiUsageService,
    private readonly workspaceService: WorkspacesService,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
  ) { }

  @Get('suggestions/:conversationId')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getSuggestions(
    @Req() req: AuthenticatedRequest,
    @Param('conversationId') conversationId: string,
    @Query('refresh') refresh?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const forceRefresh = refresh === 'true' || refresh === '1';
    const suggestions = await this.suggestionsService.generateSuggestions(workspaceId, conversationId, forceRefresh);
    return {
      message: 'AI suggested replies generated successfully',
      data: {
        suggestions,
      },
    };
  }

  @Post('knowledge')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async uploadKnowledge(
    @Req() req: AuthenticatedRequest,
    @Body('title') title: string,
    @Body('content') content: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const doc = await this.ragService.uploadKnowledgeDoc(workspaceId, title, content);
    return {
      message: 'Knowledge document uploaded and indexed successfully for vector search',
      data: {
        id: (doc as any)._id,
        docId: doc.docId,
        title: doc.title,
        r2Key: doc.r2Key ?? null,
        originalFileName: doc.originalFileName ?? null,
        mimeType: doc.mimeType ?? 'text/plain',
        fileSizeBytes: doc.fileSizeBytes ?? 0,
        storageProvider: doc.storageProvider ?? 'inline',
      },
    };
  }

  @Post('knowledge/upload')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 25 * 1024 * 1024, // 25 MB max
      },
      fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ALLOWED_KB_EXTENSIONS.has(ext)) {
          cb(null, true);
        } else {
          cb(
            new BadRequestException(
              `Unsupported knowledge base file extension '${ext || 'unknown'}'. Allowed: .pdf, .docx, .doc, .yaml, .yml, .json, .csv, .txt`,
            ),
            false,
          );
        }
      },
    }),
  )
  async uploadKnowledgeFile(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file?: Express.Multer.File,
    @Body('title') customTitle?: string,
  ) {
    const workspaceId = req.workspaceId as string;
    if (!file || !file.buffer) {
      throw new BadRequestException('No file uploaded. Provide a multipart form field named "file".');
    }

    const fileName = (customTitle && customTitle.trim()) || file.originalname || 'document.txt';
    const ext = path.extname(file.originalname || fileName).replace(/^\./, '').toLowerCase() || 'txt';
    const result = await this.ragService.ingestDocument(
      workspaceId,
      file.buffer,
      fileName,
      ext,
      file.mimetype,
    );

    return {
      message: result.duplicate
        ? 'Identical knowledge content already indexed'
        : 'Knowledge file stored in R2 and indexed successfully for vector search',
      data: {
        ...result,
        downloadUrl: `/api/ai/knowledge/${encodeURIComponent(result.docId)}/download`,
      },
    };
  }

  @Post('query')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async queryKnowledge(
    @Req() req: AuthenticatedRequest,
    @Body('query') query: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.ragService.queryKnowledgeBase(workspaceId, query);
    return {
      message: 'Knowledge base query response completed',
      data: result,
    };
  }

  @Get('knowledge/storage')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getKnowledgeStorageSummary(@Req() req: AuthenticatedRequest) {
    return this.getStorageSummary(req);
  }

  @Get('storage')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getStorageSummary(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    if (!this.subscriptionLockService) {
      return {
        message: 'Workspace storage summary retrieved',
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
      message: 'Workspace storage summary retrieved',
      data: summary,
    };
  }

  @Get('knowledge/documents')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getKnowledgeDocuments(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const documents = await this.ragService.getKnowledgeDocuments(workspaceId);
    return {
      message: 'Knowledge documents retrieved successfully',
      data: documents,
    };
  }

  @Get('knowledge')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getKnowledgeBase(
    @Req() req: AuthenticatedRequest,
  ) {
    const workspaceId = req.workspaceId as string;
    const knowledgeBase = await this.ragService.getKnowledgeBase(workspaceId);
    return {
      message: 'Knowledge base retrieved successfully',
      data: knowledgeBase,
    };
  }

  @Get('knowledge/:id/download')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async downloadKnowledge(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('mode') mode: string | undefined,
    @Res() res: Response,
  ) {
    const workspaceId = req.workspaceId as string;
    const requestedMode = mode === 'url' ? 'url' : 'stream';
    const result = await this.ragService.getKnowledgeDownload(workspaceId, id, {
      mode: requestedMode,
    });

    if (result.mode === 'url') {
      return res.json({
        success: true,
        message: 'Knowledge document download URL generated',
        data: result,
      });
    }

    const safeFilename = path.basename(result.filename).replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', result.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
    );
    if (result.contentLength !== undefined) {
      res.setHeader('Content-Length', String(result.contentLength));
    }
    return result.stream.pipe(res);
  }

  @Delete('knowledge/:id')
  @UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
  @WorkspaceRoles('owner', 'admin', 'agent')
  async deleteKnowledge(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const report = await this.ragService.deleteKnowledgeDocWithReport(workspaceId, id);
    if (!report.deleted) {
      throw new NotFoundException('Knowledge document not found');
    }
    return {
      message: 'Knowledge document deleted successfully',
      data: {
        id,
        docIds: report.docIds,
        deletedChunks: report.deletedChunks,
        deletedR2Objects: report.deletedR2Objects,
        releasedBytes: report.releasedBytes,
        success: true,
      },
    };
  }

  @Get('usage/detailed')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getDetailedUsage(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const data = await this.aiUsageService.getDetailedUsage(workspaceId);
    return {
      message: 'Detailed AI usage and audit ledger retrieved successfully',
      data,
    };
  }

  @Get('usage')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async getUsage(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const usage = await this.aiUsageService.getMonthlyUsage(workspaceId);
    const workspace = await this.workspaceService.findById(workspaceId);
    const limit = await this.aiUsageService.getMonthlyLimit(workspace?.plan);
    return {
      message: 'AI monthly usage retrieved',
      data: {
        ...usage,
        plan: workspace?.plan || 'free',
        limit,
        remainingTokens: Math.max(0, limit - usage.totalTokens),
      },
    };
  }
}