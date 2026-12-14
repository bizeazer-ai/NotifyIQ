import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Flow, FlowDocument } from '../database/schemas/flow.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';

@Injectable()
export class FlowsService {
  constructor(
    @InjectModel(Flow.name) private readonly flowModel: Model<FlowDocument>,
    @Optional() @InjectModel(Conversation.name) private readonly conversationModel?: Model<ConversationDocument>,
    @Optional() private readonly socketGateway?: SocketGateway,
  ) {}

  async createFlow(
    workspaceId: string,
    name: string,
    description: string = '',
    customNodes?: any[],
    customEdges?: any[],
    options?: {
      active?: boolean;
      priority?: number;
      targetWebhookIds?: string[];
      externalWebhookUrls?: string[];
    },
  ): Promise<FlowDocument> {
    const defaultNodes = customNodes || [
      {
        id: '1',
        type: 'trigger',
        data: { label: 'Inbound Customer Message', triggerType: 'any_message' },
        position: { x: 250, y: 50 },
      },
      {
        id: '2',
        type: 'condition',
        data: { label: 'Analyze Sentiment & Intent', conditionType: 'sentiment' },
        position: { x: 250, y: 160 },
      },
      {
        id: '3',
        type: 'send_message',
        data: {
          label: 'Send Welcome Response',
          messageText: 'Hello! Thanks for connecting with NotifyIQ support. How can we help you today?',
        },
        position: { x: 80, y: 300 },
      },
      {
        id: '4',
        type: 'human_handoff',
        data: { label: 'Escalate to Live Inbox Agent', reason: 'Negative sentiment or urgent issue detected' },
        position: { x: 420, y: 300 },
      },
    ];

    const defaultEdges = customEdges || [
      { id: 'e1-2', source: '1', target: '2' },
      { id: 'e2-3', source: '2', target: '3', label: 'positive/neutral' },
      { id: 'e2-4', source: '2', target: '4', label: 'negative/urgent' },
    ];

    // Check if workspace has any existing flows. If first flow, default to active.
    const existingCount = await this.flowModel.countDocuments({ workspaceId });
    const isFirstFlow = existingCount === 0;

    const payload: Record<string, any> = {
      workspaceId,
      name,
      description,
      nodes: defaultNodes,
      edges: defaultEdges,
      active: options?.active !== undefined ? options.active : isFirstFlow,
    };

    if (options?.priority !== undefined) payload.priority = options.priority;
    if (options?.targetWebhookIds !== undefined) payload.targetWebhookIds = options.targetWebhookIds;
    if (options?.externalWebhookUrls !== undefined) payload.externalWebhookUrls = options.externalWebhookUrls;

    return this.flowModel.create(payload);
  }

  async getFlows(workspaceId: string): Promise<FlowDocument[]> {
    return this.flowModel.find({ workspaceId }).sort({ createdAt: -1 });
  }

  async getFlowById(workspaceId: string, flowId: string): Promise<FlowDocument> {
    const flow = await this.flowModel.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new NotFoundException('Automation flow layout not found');
    }
    return flow;
  }

  async updateFlow(
    workspaceId: string,
    flowId: string,
    dto: {
      name?: string;
      description?: string;
      nodes?: any[];
      edges?: any[];
      active?: boolean;
      priority?: number;
      targetWebhookIds?: string[];
      externalWebhookUrls?: string[];
    },
  ): Promise<FlowDocument> {
    const flow = await this.getFlowById(workspaceId, flowId);

    if (dto.name !== undefined) flow.name = dto.name;
    if (dto.description !== undefined) flow.description = dto.description;
    if (dto.nodes !== undefined) flow.nodes = dto.nodes;
    if (dto.edges !== undefined) flow.edges = dto.edges;
    if (dto.active !== undefined) flow.active = dto.active;
    if (dto.priority !== undefined) flow.priority = dto.priority;
    if (dto.targetWebhookIds !== undefined) flow.targetWebhookIds = dto.targetWebhookIds;
    if (dto.externalWebhookUrls !== undefined) flow.externalWebhookUrls = dto.externalWebhookUrls;

    await flow.save();
    return flow;
  }

  async toggleFlowActive(workspaceId: string, flowId: string, active: boolean): Promise<FlowDocument> {
    const flow = await this.getFlowById(workspaceId, flowId);
    flow.active = active;
    await flow.save();
    return flow;
  }

  /**
   * Cancels an active workflow: deactivates the flow and clears any active
   * multi-turn interactive conversation sessions waiting on nodes in this flow.
   */
  async cancelFlow(
    workspaceId: string,
    flowId: string,
  ): Promise<{ flow: FlowDocument; clearedConversationsCount: number }> {
    const flow = await this.getFlowById(workspaceId, flowId);
    flow.active = false;
    await flow.save();

    let clearedConversationsCount = 0;
    if (this.conversationModel && typeof this.conversationModel.updateMany === 'function') {
      const updateRes = await this.conversationModel.updateMany(
        { workspaceId, 'activeFlowState.flowId': flowId },
        { $set: { activeFlowState: null } },
      );
      clearedConversationsCount = Number(
        (updateRes as any)?.modifiedCount ?? (updateRes as any)?.nModified ?? 0,
      );
    }

    if (this.socketGateway) {
      this.socketGateway.emitToWorkspace(workspaceId, 'flow:cancelled', {
        flowId,
        active: false,
        clearedConversationsCount,
      });
    }

    return { flow, clearedConversationsCount };
  }

  async duplicateFlow(workspaceId: string, flowId: string): Promise<FlowDocument> {
    const sourceFlow = await this.getFlowById(workspaceId, flowId);

    const payload: Record<string, any> = {
      workspaceId,
      name: `${sourceFlow.name} (Copy)`,
      description: sourceFlow.description,
      nodes: JSON.parse(JSON.stringify(sourceFlow.nodes)),
      edges: JSON.parse(JSON.stringify(sourceFlow.edges)),
      active: false,
    };
    if (sourceFlow.priority !== undefined) payload.priority = sourceFlow.priority;
    if (sourceFlow.targetWebhookIds?.length) payload.targetWebhookIds = [...sourceFlow.targetWebhookIds];
    if (sourceFlow.externalWebhookUrls?.length) payload.externalWebhookUrls = [...sourceFlow.externalWebhookUrls];

    return this.flowModel.create(payload);
  }

  async deleteFlow(workspaceId: string, flowId: string): Promise<{ deleted: boolean; id: string }> {
    const flow = await this.getFlowById(workspaceId, flowId);
    await this.flowModel.deleteOne({ _id: flow._id });
    return { deleted: true, id: flowId };
  }
}
