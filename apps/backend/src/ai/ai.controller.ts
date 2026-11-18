import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards, Req, NotFoundException } from '@nestjs/common';
import { SuggestionsService } from './suggestions.service.js';
import { RagService } from './rag.service.js';
import { AiUsageService } from './ai-usage.service.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import { AuthGuard, WorkspaceGuard } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';

@Controller('api/ai')
export class AiController {
  constructor(
    private readonly suggestionsService: SuggestionsService,
    private readonly ragService: RagService,
    private readonly aiUsageService: AiUsageService,
    private readonly workspaceService: WorkspacesService,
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
  @UseGuards(AuthGuard, WorkspaceGuard)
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
        title: doc.title,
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

  @Delete('knowledge/:id')
  @UseGuards(AuthGuard, WorkspaceGuard)
  async deleteKnowledge(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const deleted = await this.ragService.deleteKnowledgeDoc(workspaceId, id);
    if (!deleted) {
      throw new NotFoundException('Knowledge document not found');
    }
    return {
      message: 'Knowledge document deleted successfully',
      data: { id, success: true },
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