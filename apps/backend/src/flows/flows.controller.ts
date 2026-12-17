import { Controller, Get, Post, Put, Patch, Delete, Body, Param, UseGuards, Req } from '@nestjs/common';
import { FlowsService } from './flows.service.js';
import { FlowExecutionEngine } from './flow-execution.engine.js';
import { CampaignFlowService } from './campaign-flow.service.js';
import {
  CreateFlowDto,
  UpdateFlowDto,
  ToggleActiveDto,
  TestSimulationDto,
  TriggerFlowDto,
  TestApiCallDto,
} from './dto/index.js';
import { AuthGuard, WorkspaceGuard, WorkspaceRolesGuard, RequireScopes } from '../common/guards/index.js';
import type { AuthenticatedRequest } from '../common/guards/index.js';
import { WorkspaceRoles } from '../common/decorators/workspace-roles.decorator.js';

@Controller('api/flows')
@UseGuards(AuthGuard, WorkspaceGuard, WorkspaceRolesGuard)
export class FlowsController {
  constructor(
    private readonly flowsService: FlowsService,
    private readonly flowExecutionEngine: FlowExecutionEngine,
    private readonly campaignFlowService: CampaignFlowService,
  ) {}

  @Post()
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const hasExtendedOptions =
      dto.active !== undefined ||
      dto.priority !== undefined ||
      dto.targetWebhookIds !== undefined ||
      dto.externalWebhookUrls !== undefined;

    const flow = hasExtendedOptions
      ? await this.flowsService.createFlow(
          workspaceId,
          dto.name,
          dto.description || '',
          dto.nodes,
          dto.edges,
          {
            active: dto.active,
            priority: dto.priority,
            targetWebhookIds: dto.targetWebhookIds,
            externalWebhookUrls: dto.externalWebhookUrls,
          },
        )
      : await this.flowsService.createFlow(
          workspaceId,
          dto.name,
          dto.description || '',
          dto.nodes,
          dto.edges,
        );
    return {
      message: 'Automation workflow created successfully',
      data: flow,
    };
  }

  @Get()
  @RequireScopes('flows', 'read')
  async findAll(@Req() req: AuthenticatedRequest) {
    const workspaceId = req.workspaceId as string;
    const flows = await this.flowsService.getFlows(workspaceId);
    return {
      message: 'Automation workflows retrieved successfully',
      data: flows,
    };
  }

  @Get('executions/:executionId')
  @RequireScopes('flows', 'read')
  async getExecution(
    @Req() req: AuthenticatedRequest,
    @Param('executionId') executionId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const execution = await this.flowExecutionEngine.getExecutionById(workspaceId, executionId);
    return {
      message: 'Flow execution details retrieved successfully',
      data: execution,
    };
  }

  @Post('test-api-call')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async testApiCall(@Body() dto: TestApiCallDto) {
    const result = await this.flowExecutionEngine.testApiCall(dto);
    return {
      message: result.ok ? 'API call test succeeded' : 'API call test completed with error',
      data: result,
    };
  }

  @Post('test-simulation')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async testSimulation(
    @Req() req: AuthenticatedRequest,
    @Body() dto: TestSimulationDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const mergedVars = { ...(dto.context || {}), ...(dto.variables || {}) };

    if (dto.flowId) {
      const result = await this.flowExecutionEngine.executeFlowById(workspaceId, dto.flowId, {
        recipientPhone: dto.recipientPhone,
        recipientName: dto.recipientName,
        inputMessage: dto.inputMessage ?? 'Hello test simulation',
        sentiment: dto.sentiment || 'neutral',
        variables: mergedVars,
        triggerPayload: mergedVars,
        isSimulation: true,
        triggeredBy: 'simulation',
        ...(dto.awaitingNodeId ? { awaitingNodeId: dto.awaitingNodeId } : {}),
        ...(dto.buttonId ? { buttonId: dto.buttonId } : {}),
      });
      return {
        message: 'Flow simulation completed',
        data: result,
      };
    }

    const dummyConversation: any = { _id: '507f1f77bcf86cd799439011', sentiment: dto.sentiment || 'neutral', save: async () => {} };
    const dummyContact: any = {
      _id: '507f1f77bcf86cd799439022',
      phone: dto.recipientPhone || '',
      name: dto.recipientName || '',
      tags: [],
      save: async () => {},
    };

    const hasCustomOptions =
      Object.keys(mergedVars).length > 0 || Boolean(dto.recipientPhone) || Boolean(dto.recipientName);

    const result = hasCustomOptions
      ? await this.flowExecutionEngine.executeFlowForInboundMessage(
          workspaceId,
          dummyConversation,
          dummyContact,
          dto.inputMessage || 'Hello test simulation',
          dto.sentiment || 'neutral',
          true,
          {
            initialVars: mergedVars,
            recipientPhone: dto.recipientPhone,
            recipientName: dto.recipientName,
          },
        )
      : await this.flowExecutionEngine.executeFlowForInboundMessage(
          workspaceId,
          dummyConversation,
          dummyContact,
          dto.inputMessage || 'Hello test simulation',
          dto.sentiment || 'neutral',
          true, // isSimulation
        );

    return {
      message: 'Flow simulation completed',
      data: result,
    };
  }

  @Post(':flowId/test-simulation')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async testFlowSimulation(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
    @Body() dto: TestSimulationDto,
  ) {
    return this.testSimulation(req, { ...dto, flowId });
  }

  @Get('campaign/:campaignId/analytics')
  @RequireScopes('flows', 'read')
  async getCampaignFlowAnalytics(
    @Req() req: AuthenticatedRequest,
    @Param('campaignId') campaignId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const analytics = await this.campaignFlowService.getFlowAnalytics(campaignId, workspaceId);
    return {
      message: 'Campaign flow analytics retrieved successfully',
      data: analytics,
    };
  }

  @Get(':flowId/executions')
  @RequireScopes('flows', 'read')
  async listExecutions(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const executions = await this.flowExecutionEngine.getFlowExecutions(workspaceId, flowId);
    return {
      message: 'Flow executions retrieved successfully',
      data: executions,
    };
  }

  @Get(':flowId')
  @RequireScopes('flows', 'read')
  async findOne(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const flow = await this.flowsService.getFlowById(workspaceId, flowId);
    return {
      message: 'Automation workflow details retrieved successfully',
      data: flow,
    };
  }

  @Post(':flowId/trigger')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async triggerFlow(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
    @Body() dto: TriggerFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const mergedVariables: Record<string, any> = {
      ...(dto.context || {}),
      ...(dto.variables || {}),
      ...(dto.orderId ? { orderId: dto.orderId } : {}),
      ...(dto.customerId ? { customerId: dto.customerId } : {}),
      ...(dto.metadata ? { metadata: dto.metadata } : {}),
    };

    const result = await this.flowExecutionEngine.executeFlowById(workspaceId, flowId, {
      recipientPhone: dto.recipientPhone || dto.phone || dto.to,
      recipientName: dto.recipientName,
      inputMessage: dto.inputMessage,
      sentiment: dto.sentiment,
      variables: mergedVariables,
      triggerPayload: mergedVariables,
      targetWebhookIds: dto.targetWebhookIds,
      externalWebhookUrls: dto.externalWebhookUrls,
      isSimulation: dto.isSimulation,
      triggeredBy: dto.isSimulation ? 'simulation' : 'api',
    });

    return {
      message: 'Automation workflow triggered successfully',
      data: result,
    };
  }

  @Post(':flowId/execute')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows', 'send')
  async executeFlow(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
    @Body() dto: TriggerFlowDto,
  ) {
    return this.triggerFlow(req, flowId, dto);
  }

  @Put(':flowId')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
    @Body() dto: UpdateFlowDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const flow = await this.flowsService.updateFlow(workspaceId, flowId, dto);
    return {
      message: 'Automation workflow updated successfully',
      data: flow,
    };
  }

  @Patch(':flowId/toggle')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async toggleActive(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
    @Body() dto: ToggleActiveDto,
  ) {
    const workspaceId = req.workspaceId as string;
    const flow = await this.flowsService.toggleFlowActive(workspaceId, flowId, dto.active);
    return {
      message: `Automation workflow ${dto.active ? 'activated' : 'deactivated'} successfully`,
      data: flow,
    };
  }

  @Post(':flowId/cancel')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async cancelFlow(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.flowsService.cancelFlow(workspaceId, flowId);
    return {
      message: 'Automation workflow cancelled and active chat sessions cleared',
      data: result,
    };
  }

  @Post('sessions/:sessionId/cancel')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async cancelCampaignFlowSession(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const cancelled = await this.campaignFlowService.cancelSession(sessionId, workspaceId);
    return {
      message: cancelled ? 'Campaign flow session cancelled' : 'No active session found to cancel',
      data: { sessionId, cancelled },
    };
  }

  @Post(':flowId/duplicate')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async duplicate(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const flow = await this.flowsService.duplicateFlow(workspaceId, flowId);
    return {
      message: 'Automation workflow duplicated successfully',
      data: flow,
    };
  }

  @Delete(':flowId')
  @WorkspaceRoles('owner', 'admin')
  @RequireScopes('flows')
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('flowId') flowId: string,
  ) {
    const workspaceId = req.workspaceId as string;
    const result = await this.flowsService.deleteFlow(workspaceId, flowId);
    return {
      message: 'Automation workflow deleted successfully',
      data: result,
    };
  }
}
