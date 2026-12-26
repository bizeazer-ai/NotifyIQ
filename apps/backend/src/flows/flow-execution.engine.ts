import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import crypto from 'node:crypto';
import { Flow, FlowDocument } from '../database/schemas/flow.schema.js';
import { Message, MessageDocument } from '../database/schemas/message.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { RagService } from '../ai/rag.service.js';
import { MessagesService } from '../messages/messages.service.js';
import {
  OutboundWebhookDispatcher,
  WebhookDeliveryAttempt,
} from '../outbound-webhooks/outbound-webhook.dispatcher.js';
import { OutboundWebhookEventType } from '../database/schemas/outbound-webhook.schema.js';
import { assertSafeExternalUrl } from '../outbound-webhooks/url-safety.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';
import { WhatsappFlowsService } from '../whatsapp-flows/whatsapp-flows.service.js';
import { ExecutionTraceService } from '../execution-traces/execution-trace.service.js';

export type FlowExecutionStatus = 'completed' | 'partial' | 'failed' | 'skipped';

export interface FlowExecutionLogStep {
  nodeId: string;
  type: string;
  label: string;
  status?: 'success' | 'failed' | 'timeout';
  durationMs?: number;
  detail?: string;
  output?: Record<string, any>;
}

export interface FlowExecutionResult {
  executionId?: string;
  status?: FlowExecutionStatus;
  executed: boolean;
  reason?: string;
  flowId?: string;
  flowName?: string;
  triggeredBy?: 'inbound' | 'api' | 'simulation' | 'campaign';
  recipientPhone?: string;
  nodesExecuted?: string[];
  actionsTaken?: string[];
  variables?: Record<string, any>;
  apiResponses?: Array<{
    nodeId?: string;
    method: string;
    url: string;
    statusCode: number | null;
    ok: boolean;
    durationMs: number;
    latencyMs?: number;
    mappedVariables?: Record<string, any>;
    error?: string;
  }>;
  webhookDeliveries?: WebhookDeliveryAttempt[];
  executionLog?: FlowExecutionLogStep[];
  awaitingResponse?: boolean;
  awaitingNodeId?: string;
  interactiveOptions?: {
    type: 'buttons' | 'list';
    headerText?: string;
    bodyText: string;
    footerText?: string;
    buttonText?: string;
    items: Array<{ id: string; title: string; description?: string }>;
  };
  startedAt?: string;
  completedAt?: string;
}

export interface ExtractedJsonPath {
  path: string;
  suggestedKey: string;
  preview: string;
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object';
}

export interface TestApiCallResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  method: string;
  url: string;
  rawResponse: any;
  rawBody: string;
  mappedVariables: Record<string, any>;
  extractedPaths: ExtractedJsonPath[];
  error?: string;
}

export interface FlowExecutionContext {
  contact: {
    id?: string;
    phone?: string;
    name?: string;
    tags?: string[];
    leadStatus?: string;
  };
  message: {
    body: string;
    sentiment?: string;
  };
  trigger: Record<string, any>;
  vars: Record<string, any>;
  api: Record<string, any>;
}

export interface ApiCallNodeResult {
  ok: boolean;
  statusCode: number | null;
  data: any;
  rawBody: string;
  mappedVariables: Record<string, any>;
  durationMs: number;
  url: string;
  method: string;
  error?: string;
}

export interface ExecuteFlowByIdOptions {
  recipientPhone?: string;
  recipientName?: string;
  inputMessage?: string;
  sentiment?: string;
  variables?: Record<string, any>;
  triggerPayload?: Record<string, any>;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
  isSimulation?: boolean;
  triggeredBy?: 'inbound' | 'api' | 'simulation' | 'campaign';
  awaitingNodeId?: string;
  buttonId?: string;
}

const MAX_EXECUTION_HISTORY = 200;

@Injectable()
export class FlowExecutionEngine {
  private readonly logger = new Logger(FlowExecutionEngine.name);
  private readonly executionHistory = new Map<string, FlowExecutionResult & { workspaceId: string }>();

  constructor(
    @InjectModel(Flow.name) private readonly flowModel: Model<FlowDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    private readonly socketGateway: SocketGateway,
    private readonly ragService: RagService,
    private readonly messagesService: MessagesService,
    @Optional() private readonly dispatcher?: OutboundWebhookDispatcher,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly whatsappFlowsService?: WhatsappFlowsService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) { }


  /**
   * Evaluates and executes active flow graph for an inbound message
   */
  async executeFlowForInboundMessage(
    workspaceId: string,
    conversation: ConversationDocument,
    contact: ContactDocument,
    messageBody: string,
    sentiment: string = 'neutral',
    isSimulation: boolean = false,
    options?: {
      initialVars?: Record<string, any>;
      recipientPhone?: string;
      recipientName?: string;
    },
  ): Promise<FlowExecutionResult> {
    const startedAt = new Date().toISOString();
    const emptyTrace = (reason: string, status: FlowExecutionStatus): FlowExecutionResult => ({
      executionId: `exec_${crypto.randomBytes(8).toString('hex')}`,
      status,
      executed: false,
      reason,
      triggeredBy: isSimulation ? 'simulation' : 'inbound',
      nodesExecuted: [],
      actionsTaken: [],
      variables: { ...(options?.initialVars || {}) },
      apiResponses: [],
      webhookDeliveries: [],
      executionLog: [],
      startedAt,
      completedAt: new Date().toISOString(),
    });

    if (this.subscriptionLockService && !isSimulation) {
      const allowed = await this.subscriptionLockService.hasFeatureAccess(
        workspaceId,
        PlatformFeature.AUTO_REPLY,
      );
      if (!allowed) {
        return emptyTrace('subscription_locked', 'failed');
      }
    }

    const activeFlowsQuery: any = this.flowModel.find(
      { workspaceId, active: true },
      { recentExecutions: 0 },
    );
    const sortedQuery =
      typeof activeFlowsQuery?.sort === 'function'
        ? activeFlowsQuery.sort({ priority: -1, createdAt: -1 })
        : activeFlowsQuery;
    const activeFlows =
      typeof sortedQuery?.lean === 'function' ? await sortedQuery.lean() : await sortedQuery;
    if (!activeFlows || activeFlows.length === 0) {
      return emptyTrace('no_active_flow', 'skipped');
    }

    let targetFlow: FlowDocument | null = null;
    let matchedTriggerNode: any = null;
    let resumedVars: Record<string, any> = {};

    // 0. Pass 0: Check if this conversation is awaiting an interactive button/list reply
    const pendingState = (conversation as any)?.activeFlowState;
    if (pendingState?.flowId && pendingState?.awaitingNodeId) {
      const pendingFlow = activeFlows.find(
        (f) => f._id?.toString() === String(pendingState.flowId),
      );
      if (pendingFlow) {
        const waitingNode = (pendingFlow.nodes || []).find(
          (n: any) => n.id === pendingState.awaitingNodeId,
        );
        const isTimedOut =
          Boolean(pendingState.timeoutAt) && new Date(pendingState.timeoutAt) < new Date();
        if (waitingNode) {
          const nextNode = this.resolveInteractiveBranchNode(
            pendingFlow,
            waitingNode,
            messageBody,
            undefined,
            isTimedOut,
          );
          if (!isSimulation) {
            (conversation as any).activeFlowState = null;
            if (typeof conversation.save === 'function') {
              await conversation.save().catch(() => { });
            }
          }
          if (nextNode) {
            targetFlow = pendingFlow;
            matchedTriggerNode = nextNode;
            resumedVars = {
              ...(pendingState.variables || {}),
              lastSelectedOption: messageBody,
            };
          }
        }
      }
    }
    // 1. Pass 1: Look for explicit keyword / regex / AI-keyword match across active flows
    if (!targetFlow) {
      for (const flowItem of activeFlows) {
        if (!flowItem.nodes || flowItem.nodes.length === 0) continue;
        const triggers = flowItem.nodes.filter((n: any) => n.type === 'trigger');

        for (const tn of triggers) {
          const config = tn.data || {};
          const triggerType = config.triggerType || 'any_message';
          const matchesKeywords =
            Array.isArray(config.keywords) &&
            config.keywords.some((kw: string) => {
              const cleanKw = String(kw || '').trim().toLowerCase();
              return cleanKw.length > 0 && messageBody.toLowerCase().includes(cleanKw);
            });

          let matchesRegex = false;
          if (typeof config.regex === 'string' && config.regex.trim().length > 0) {
            try {
              const re = new RegExp(`\\b(${config.regex.trim()})\\b`, 'i');
              matchesRegex = re.test(messageBody);
            } catch {
              matchesRegex = false;
            }
          }
          if (
            (triggerType === 'keyword' && (matchesKeywords || matchesRegex)) ||
            (triggerType !== 'whatsapp_flow_submitted' &&
              triggerType !== 'api_trigger' &&
              triggerType !== 'webhook' &&
              (matchesKeywords || matchesRegex))
          ) {
            targetFlow = flowItem;
            matchedTriggerNode = tn;
            break;
          }
        }
        if (targetFlow) break;
      }
    }


    // 2. Pass 2: If no explicit keyword matched, find default catch-all active flow (exclude whatsapp_flow_submitted triggers)
    if (!targetFlow) {
      for (const flowItem of activeFlows) {
        if (!flowItem.nodes || flowItem.nodes.length === 0) continue;
        const defaultTrigger = flowItem.nodes.find(
          (n: any) =>
            n.type === 'trigger' &&
            (n.data?.triggerType === 'any_message' ||
              (!n.data?.triggerType && !n.data?.keywords?.length && !n.data?.regex)),
        );
        if (defaultTrigger) {
          targetFlow = flowItem;
          matchedTriggerNode = defaultTrigger;
          break;
        }
      }
    }


    if (!targetFlow || !matchedTriggerNode) {
      await this.traceService?.recordStep({
        stage: 'flow_engine',
        name: 'Evaluate Automation Flow Triggers',
        component: 'FlowExecutionEngine',
        status: 'skipped',
        summary: 'No active flow trigger matched inbound message',
        input: { workspaceId, messageBody, sentiment, activeFlowsCount: activeFlows.length },
        output: { executed: false, reason: 'no_matching_trigger' },
      });
      return emptyTrace('no_matching_trigger', 'skipped');
    }

    const baseContact =
      contact && typeof (contact as any).toObject === 'function'
        ? (contact as any).toObject()
        : contact;
    const effectiveContact =
      options?.recipientPhone || options?.recipientName
        ? {
            ...(baseContact || {}),
            _id: (contact as any)?._id,
            phone: options.recipientPhone || (contact as any)?.phone,
            name: options.recipientName || (contact as any)?.name,
            save: typeof (contact as any)?.save === 'function' ? (contact as any).save.bind(contact) : undefined,
          }
        : contact;

    return MessagesService.runAsAutomation(() =>
      this.runFlowGraph({
      workspaceId,
      flow: targetFlow,
      startNode: matchedTriggerNode,
      conversation,
      contact: effectiveContact,
      messageBody,
      sentiment,
      isSimulation,
      triggeredBy: isSimulation ? 'simulation' : 'inbound',
      initialVars: { ...resumedVars, ...(options?.initialVars || {}) },
      triggerPayload: { ...resumedVars, ...(options?.initialVars || {}) },
      }),
    );
  }

  /**
   * Programmatically executes a specific flow by ID (used by external API key triggers,
   * simulations, and campaign flow integrations).
   */
  async executeFlowById(
    workspaceId: string,
    flowId: string,
    options: ExecuteFlowByIdOptions = {},
  ): Promise<FlowExecutionResult> {
    const isSimulation = Boolean(options.isSimulation);

    if (this.subscriptionLockService && !isSimulation) {
      await this.subscriptionLockService.assertFeatureAccess(
        workspaceId,
        PlatformFeature.AUTO_REPLY,
      );
    }

    const flow = await this.flowModel.findOne({ _id: flowId, workspaceId });
    if (!flow) {
      throw new NotFoundException('Automation flow layout not found');
    }

    const nodes = flow.nodes || [];
    if (nodes.length === 0) {
      const now = new Date().toISOString();
      return {
        executionId: `exec_${crypto.randomBytes(8).toString('hex')}`,
        status: 'skipped',
        executed: false,
        reason: 'empty_flow',
        flowId: flow._id.toString(),
        flowName: flow.name,
        triggeredBy: options.triggeredBy || (isSimulation ? 'simulation' : 'api'),
        nodesExecuted: [],
        actionsTaken: [],
        variables: { ...(options.triggerPayload || {}), ...(options.variables || {}) },
        apiResponses: [],
        webhookDeliveries: [],
        executionLog: [],
        startedAt: now,
        completedAt: now,
      };
    }

    const triggeredBy = options.triggeredBy || (isSimulation ? 'simulation' : 'api');
    const triggers = nodes.filter((n: any) => n.type === 'trigger');
    let startNode =
      triggers.find((n: any) => n.data?.triggerType === 'api_trigger' || n.data?.triggerType === 'webhook') ||
      triggers[0] ||
      nodes[0];

    if (options.awaitingNodeId) {
      const waitingNode = nodes.find((n: any) => n.id === options.awaitingNodeId);
      if (waitingNode) {
        const branched = this.resolveInteractiveBranchNode(
          flow,
          waitingNode,
          options.inputMessage || '',
          options.buttonId,
          false,
        );
        if (branched) {
          startNode = branched;
        }
      }
    }

    const normalizedPhone = options.recipientPhone
      ? options.recipientPhone.trim().startsWith('+')
        ? options.recipientPhone.trim()
        : `+${options.recipientPhone.trim().replace(/^0+/, '')}`
      : undefined;

    let contact: any = null;
    if (normalizedPhone && typeof this.contactModel?.findOne === 'function') {
      try {
        contact = await this.contactModel.findOne({ workspaceId, phone: normalizedPhone });
      } catch {
        contact = null;
      }
    }
    if (!contact) {
      contact = {
        _id: 'api_trigger_contact',
        phone: normalizedPhone || '',
        name: options.recipientName || options.variables?.customerName || 'Customer',
        tags: [],
        leadStatus: 'new',
        save: async () => { },
      };
    }

    let conversation: any = null;
    if (contact?._id && contact._id !== 'api_trigger_contact' && typeof this.conversationModel?.findOne === 'function') {
      try {
        conversation = await this.conversationModel.findOne({
          workspaceId,
          contactId: contact._id.toString(),
        });
      } catch {
        conversation = null;
      }
    }
    if (!conversation) {
      conversation = {
        _id: 'api_trigger_conversation',
        sentiment: options.sentiment || 'neutral',
        save: async () => { },
      };
    }

    const initialVars: Record<string, any> = {
      ...(options.triggerPayload || {}),
      ...(options.variables || {}),
    };

    const executeById = () =>
      MessagesService.runAsAutomation(() =>
        this.runFlowGraph({
          workspaceId,
          flow,
          startNode,
          conversation,
          contact,
          messageBody: options.inputMessage || '',
          sentiment: options.sentiment || 'neutral',
          isSimulation,
          triggeredBy,
          initialVars,
          triggerPayload: options.triggerPayload || options.variables || {},
          targetWebhookIds: options.targetWebhookIds,
          externalWebhookUrls: options.externalWebhookUrls,
        }),
      );

    if (!this.traceService) {
      return executeById();
    }

    return this.traceService.withTrace(
      {
        category: 'flow_execution',
        operation: `flow.execute_${triggeredBy}`,
        title: `Flow "${flow.name}" (${triggeredBy})`,
        workspaceId,
        flowId: flow._id.toString(),
        actorPhone: normalizedPhone || null,
        source: 'flow_execution_engine',
        requestPayload: {
          flowId: flow._id.toString(),
          flowName: flow.name,
          triggeredBy,
          inputMessage: options.inputMessage,
          variables: options.variables,
          triggerPayload: options.triggerPayload,
        },
        tags: ['flow', triggeredBy],
      },
      async () => executeById(),
    );
  }

  /**
   * Lists recent executions for a given flow within the workspace.
   */
  async getFlowExecutions(workspaceId: string, flowId: string): Promise<FlowExecutionResult[]> {
    const flow = await this.flowModel.findOne({ _id: flowId, workspaceId }).lean();
    if (!flow) {
      throw new NotFoundException('Automation flow layout not found');
    }

    const persisted = Array.isArray((flow as any).recentExecutions)
      ? [...((flow as any).recentExecutions as FlowExecutionResult[])]
      : [];

    const inMem = Array.from(this.executionHistory.values())
      .filter((e) => e.workspaceId === workspaceId && e.flowId === flow._id.toString())
      .map(({ workspaceId: _ws, ...rest }) => rest);

    const byId = new Map<string, FlowExecutionResult>();
    for (const item of [...persisted, ...inMem]) {
      if (item.executionId) {
        byId.set(item.executionId, this.normalizeExecutionTrace(item));
      }
    }

    return Array.from(byId.values()).sort((a, b) =>
      (b.startedAt || '').localeCompare(a.startedAt || ''),
    );
  }

  /**
   * Retrieves a single execution snapshot by executionId scoped to the workspace.
   */
  async getExecutionById(workspaceId: string, executionId: string): Promise<FlowExecutionResult> {
    const cached = this.executionHistory.get(`${workspaceId}:${executionId}`);
    if (cached) {
      const { workspaceId: _ws, ...rest } = cached;
      return this.normalizeExecutionTrace(rest);
    }

    if (typeof this.flowModel?.findOne === 'function') {
      const flow = await this.flowModel
        .findOne({ workspaceId, 'recentExecutions.executionId': executionId })
        .lean();
      const found = (flow as any)?.recentExecutions?.find(
        (e: any) => e.executionId === executionId,
      );
      if (found) {
        return this.normalizeExecutionTrace(found);
      }
    }

    throw new NotFoundException(`Flow execution '${executionId}' not found`);
  }

  /**
   * Core graph walker shared by inbound message triggers and programmatic API triggers.
   */
  private async runFlowGraph(params: {
    workspaceId: string;
    flow: FlowDocument;
    startNode: any;
    conversation: any;
    contact: any;
    messageBody: string;
    sentiment: string;
    isSimulation: boolean;
    triggeredBy: 'inbound' | 'api' | 'simulation' | 'campaign';
    initialVars?: Record<string, any>;
    triggerPayload?: Record<string, any>;
    targetWebhookIds?: string[];
    externalWebhookUrls?: string[];
  }): Promise<FlowExecutionResult> {
    const {
      workspaceId,
      flow,
      startNode,
      conversation,
      contact,
      messageBody,
      sentiment,
      isSimulation,
      triggeredBy,
      initialVars = {},
      triggerPayload = {},
      targetWebhookIds,
      externalWebhookUrls,
    } = params;

    const executionId = `exec_${crypto.randomBytes(8).toString('hex')}`;
    const startedAt = new Date().toISOString();

    // Cycle detection guard: DFS cycle detection
    if (this.hasCycle(flow.nodes || [], flow.edges || [])) {
      this.logger.warn(
        `[FlowExecutionEngine] Cycle detected in flow ${flow._id} (${flow.name}). Aborting execution to prevent infinite loops.`,
      );
      return {
        executionId,
        status: 'failed',
        executed: false,
        reason: 'cycle_detected',
        flowId: flow._id.toString(),
        flowName: flow.name,
        triggeredBy,
        nodesExecuted: [],
        actionsTaken: [],
        variables: { ...initialVars },
        apiResponses: [],
        webhookDeliveries: [],
        executionLog: [],
        startedAt,
        completedAt: new Date().toISOString(),
      };
    }

    const ctx: FlowExecutionContext = {
      contact: {
        id: contact?._id?.toString?.() || undefined,
        phone: contact?.phone || '',
        name: contact?.name || '',
        tags: Array.isArray(contact?.tags) ? [...contact.tags] : [],
        leadStatus: contact?.leadStatus || 'new',
      },
      message: {
        body: messageBody || '',
        sentiment,
      },
      trigger: { ...triggerPayload },
      vars: { ...initialVars },
      api: {},
    };

    const visitedNodes = new Set<string>();
    const executionLog: FlowExecutionLogStep[] = [];
    const actionsTaken: string[] = [];
    const apiResponses: NonNullable<FlowExecutionResult['apiResponses']> = [];
    const webhookDeliveries: WebhookDeliveryAttempt[] = [];

    const combinedTargetWebhookIds = Array.from(
      new Set([...(flow.targetWebhookIds || []), ...(targetWebhookIds || [])]),
    );
    const combinedExternalUrls = Array.from(
      new Set([...(flow.externalWebhookUrls || []), ...(externalWebhookUrls || [])]),
    );

    let awaitingResponse = false;
    let awaitingNodeId: string | undefined;
    let interactiveOptions: FlowExecutionResult['interactiveOptions'] | undefined;

    let currentNodeId: string | null = startNode.id;
    let steps = 0;
    const maxSteps = 25;

    while (currentNodeId && steps < maxSteps) {
      steps++;
      if (visitedNodes.has(currentNodeId)) {
        this.logger.warn(`Loop detected in flow ${flow._id} at node ${currentNodeId}`);
        break;
      }

      const currentNode = flow.nodes.find((n: any) => n.id === currentNodeId);
      if (!currentNode) break;

      visitedNodes.add(currentNodeId);
      const nodeLabel = currentNode.data?.label || currentNode.type;
      const stepStartTime = Date.now();

      switch (currentNode.type) {
        case 'trigger': {
          executionLog.push({
            nodeId: currentNode.id,
            type: 'trigger',
            label: nodeLabel,
            status: 'success',
            durationMs: Date.now() - stepStartTime,
            detail:
              triggeredBy === 'api'
                ? `Triggered programmatically via API`
                : `Matched inbound query: "${messageBody}"`,
          });
          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        case 'condition': {
          const config = currentNode.data || {};
          const selectedRoute = this.evaluateConditionNode(config, ctx, messageBody, sentiment);

          executionLog.push({
            nodeId: currentNode.id,
            type: 'condition',
            label: nodeLabel,
            status: 'success',
            durationMs: Date.now() - stepStartTime,
            detail: `Evaluated route: ${selectedRoute}`,
            output: { route: selectedRoute },
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, selectedRoute);
          break;
        }

        case 'api_call':
        case 'http_request': {
          const config = currentNode.data || {};
          const apiResult = await this.executeApiCallConfig(config, ctx);

          apiResponses.push({
            nodeId: currentNode.id,
            method: apiResult.method,
            url: apiResult.url,
            statusCode: apiResult.statusCode,
            ok: apiResult.ok,
            durationMs: apiResult.durationMs,
            latencyMs: apiResult.durationMs,
            mappedVariables: apiResult.mappedVariables,
            error: apiResult.error,
          });

          actionsTaken.push(
            `api_call ${apiResult.method} ${apiResult.url}: ${apiResult.statusCode ?? 'ERR'}`,
          );

          executionLog.push({
            nodeId: currentNode.id,
            type: currentNode.type,
            label: nodeLabel,
            status: apiResult.ok
              ? 'success'
              : apiResult.error?.toLowerCase().includes('timeout')
                ? 'timeout'
                : 'failed',
            durationMs: apiResult.durationMs,
            detail: apiResult.ok
              ? `${apiResult.method} ${apiResult.url} → HTTP ${apiResult.statusCode}`
              : `${apiResult.method} ${apiResult.url} failed: ${apiResult.error || `HTTP ${apiResult.statusCode}`}`,
            output: {
              statusCode: apiResult.statusCode,
              ok: apiResult.ok,
              mappedVariables: apiResult.mappedVariables,
            },
          });

          // Emit flow.api_completed event for external listeners
          if (!isSimulation && this.dispatcher) {
            try {
              const dispatchRes = await this.dispatcher.dispatchEvent(
                workspaceId,
                'flow.api_completed',
                {
                  executionId,
                  flowId: flow._id.toString(),
                  flowName: flow.name,
                  nodeId: currentNode.id,
                  method: apiResult.method,
                  url: apiResult.url,
                  statusCode: apiResult.statusCode,
                  ok: apiResult.ok,
                  mappedVariables: apiResult.mappedVariables,
                  contactPhone: ctx.contact.phone,
                },
                combinedTargetWebhookIds.length || combinedExternalUrls.length
                  ? {
                    targetWebhookIds: combinedTargetWebhookIds,
                    externalWebhookUrls: combinedExternalUrls,
                    includeSubscribed: true,
                  }
                  : undefined,
              );
              if (dispatchRes?.deliveries) {
                webhookDeliveries.push(...dispatchRes.deliveries);
              }
            } catch (err: any) {
              this.logger.error(`[FlowEngine] Dispatcher (flow.api_completed) error: ${err.message}`);
            }
          }

          if (!apiResult.ok && config.continueOnError === false) {
            // Try matching an explicit error edge; stop if none exists
            const errorEdgeTarget = this.getExplicitEdgeTarget(flow, currentNode.id, 'error') ||
              this.getExplicitEdgeTarget(flow, currentNode.id, 'false');
            currentNodeId = errorEdgeTarget;
          } else {
            const routeHint = apiResult.ok ? 'success' : 'error';
            currentNodeId =
              this.getExplicitEdgeTarget(flow, currentNode.id, String(apiResult.statusCode ?? '')) ||
              this.getExplicitEdgeTarget(flow, currentNode.id, routeHint) ||
              this.getNextNodeId(flow, currentNode.id, null);
          }
          break;
        }

        case 'webhook_dispatch': {
          const config = currentNode.data || {};
          const eventName = (config.webhookEvent || 'flow.executed') as OutboundWebhookEventType;
          const nodeWebhookIds = Array.isArray(config.targetWebhookIds) && config.targetWebhookIds.length
            ? config.targetWebhookIds
            : combinedTargetWebhookIds;
          const nodeExternalUrls = Array.isArray(config.externalWebhookUrls) && config.externalWebhookUrls.length
            ? config.externalWebhookUrls
            : combinedExternalUrls;

          const customPayload = config.webhookPayload
            ? this.interpolateValue(
              typeof config.webhookPayload === 'string'
                ? this.safeJsonParse(config.webhookPayload, { message: config.webhookPayload })
                : config.webhookPayload,
              ctx,
            )
            : {};

          const payloadData = {
            executionId,
            flowId: flow._id.toString(),
            flowName: flow.name,
            nodeId: currentNode.id,
            contact: ctx.contact,
            variables: ctx.vars,
            api: ctx.api,
            ...(typeof customPayload === 'object' && customPayload !== null ? customPayload : { value: customPayload }),
          };

          let stepStatus: 'success' | 'failed' = 'success';
          let detail = isSimulation
            ? `[Simulation] Prepared webhook dispatch (${eventName})`
            : `Dispatched webhook event '${eventName}'`;

          if (!isSimulation && this.dispatcher) {
            try {
              const res = await this.dispatcher.dispatchEvent(workspaceId, eventName, payloadData, {
                targetWebhookIds: nodeWebhookIds.length ? nodeWebhookIds : undefined,
                externalWebhookUrls: nodeExternalUrls.length ? nodeExternalUrls : undefined,
                includeSubscribed: nodeWebhookIds.length === 0,
              });
              if (res?.deliveries) {
                webhookDeliveries.push(...res.deliveries);
                detail = `Dispatched '${eventName}' (${res.deliveredCount} delivered, ${res.failedCount} failed)`;
                if (res.deliveredCount === 0 && res.failedCount > 0) {
                  stepStatus = 'failed';
                }
              }
            } catch (err: any) {
              stepStatus = 'failed';
              detail = `Webhook dispatch failed: ${err.message}`;
            }
          }

          actionsTaken.push(`webhook_dispatch: ${eventName}`);
          executionLog.push({
            nodeId: currentNode.id,
            type: 'webhook_dispatch',
            label: nodeLabel,
            status: stepStatus,
            durationMs: Date.now() - stepStartTime,
            detail,
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        case 'send_message': {
          const config = currentNode.data || {};
          const delaySec = Math.min(Math.max(Number(config.delaySeconds) || 0, 0), 15);
          if (delaySec > 0 && !isSimulation) {
            await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
          }

          const rawHeader = config.headerText ? this.interpolateString(config.headerText, ctx) : '';
          const rawFooter = config.footerText ? this.interpolateString(config.footerText, ctx) : '';
          const rawTemplate = config.messageText || config.label || 'Thank you for contacting us!';
          const msgText = this.interpolateString(rawTemplate, ctx);
          let stepStatus: 'success' | 'failed' = 'success';

          const buttonsList = Array.isArray(config.buttons)
            ? config.buttons
              .filter((b: any) => b?.title?.trim())
              .slice(0, 3)
              .map((b: any, idx: number) => ({
                id: String(b.id || `btn_${idx + 1}`),
                title: this.interpolateString(b.title, ctx).slice(0, 20),
              }))
            : [];

          const listSections = Array.isArray(config.listSections)
            ? config.listSections
              .map((sec: any, sIdx: number) => ({
                title: this.interpolateString(sec.title || `Options ${sIdx + 1}`, ctx).slice(0, 24),
                rows: Array.isArray(sec.rows)
                  ? sec.rows
                    .filter((r: any) => r?.title?.trim())
                    .map((r: any, rIdx: number) => ({
                      id: String(r.id || `list_${sIdx}_${rIdx}`),
                      title: this.interpolateString(r.title, ctx).slice(0, 24),
                      description: r.description
                        ? this.interpolateString(r.description, ctx).slice(0, 72)
                        : undefined,
                    }))
                  : [],
              }))
              .filter((sec: any) => sec.rows.length > 0)
            : [];

          const listItemsFlat = listSections.flatMap((sec: any) => sec.rows);
          const hasList = listItemsFlat.length > 0;
          const hasButtons = !hasList && buttonsList.length > 0;

          if (!isSimulation && contact?.phone) {
            try {
              if (
                hasList &&
                typeof (this.messagesService as any).sendInteractiveListMessage === 'function'
              ) {
                await this.executeWithTimeout(
                  (this.messagesService as any).sendInteractiveListMessage(workspaceId, {
                    to: contact.phone,
                    headerText: rawHeader || undefined,
                    bodyText: msgText,
                    footerText: rawFooter || undefined,
                    buttonText: config.listButtonText || 'View Options',
                    sections: listSections,
                  }),
                  10000,
                  null,
                );
              } else if (
                hasButtons &&
                typeof (this.messagesService as any).sendInteractiveButtonsMessage === 'function'
              ) {
                await this.executeWithTimeout(
                  (this.messagesService as any).sendInteractiveButtonsMessage(workspaceId, {
                    to: contact.phone,
                    headerText: rawHeader || undefined,
                    bodyText: msgText,
                    footerText: rawFooter || undefined,
                    buttons: buttonsList,
                  }),
                  10000,
                  null,
                );
              } else {
                const formattedBody = [rawHeader, msgText, rawFooter].filter(Boolean).join('\n\n');
                await this.executeWithTimeout(
                  this.messagesService.sendTextMessage(workspaceId, {
                    to: contact.phone,
                    body: formattedBody,
                  }),
                  10000,
                  null,
                );
              }
            } catch (err: any) {
              stepStatus = 'failed';
              this.logger.error(
                `Failed to dispatch Meta WhatsApp message for flow node ${currentNode.id}: ${err.message}`,
              );
            }
          }

          actionsTaken.push(
            `sent_message: ${msgText}${hasButtons ? ` [${buttonsList.map((b: any) => b.title).join(', ')}]` : ''}${hasList ? ` [List: ${listItemsFlat.map((r: any) => r.title).join(', ')}]` : ''}`,
          );
          executionLog.push({
            nodeId: currentNode.id,
            type: 'send_message',
            label: nodeLabel,
            status: stepStatus,
            durationMs: Date.now() - stepStartTime,
            detail: isSimulation
              ? `[Simulation${delaySec > 0 ? `, +${delaySec}s delay` : ''}] Dispatched message: "${msgText}"`
              : `Dispatched message: "${msgText}"`,
          });

          const nodeEdges = (flow.edges || []).filter((e: any) => e.source === currentNode.id);
          const hasInteractiveHandles =
            (hasButtons || hasList) &&
            (nodeEdges.some((e: any) => e.sourceHandle && e.sourceHandle !== 'default' && e.sourceHandle !== 'timeout') ||
              nodeEdges.length === 0);

          if (hasInteractiveHandles) {
            awaitingResponse = true;
            awaitingNodeId = currentNode.id;
            interactiveOptions = {
              type: hasList ? 'list' : 'buttons',
              headerText: rawHeader || undefined,
              bodyText: msgText,
              footerText: rawFooter || undefined,
              buttonText: hasList ? config.listButtonText || 'View Options' : undefined,
              items: hasList ? listItemsFlat : buttonsList,
            };

            if (!isSimulation && conversation) {
              const timeoutSec =
                config.timeoutEnabled && Number(config.timeoutSeconds) > 0
                  ? Number(config.timeoutSeconds)
                  : null;
              (conversation as any).activeFlowState = {
                flowId: flow._id.toString(),
                awaitingNodeId: currentNode.id,
                timeoutAt: timeoutSec ? new Date(Date.now() + timeoutSec * 1000) : null,
                variables: ctx.vars,
              };
              if (typeof conversation.save === 'function') {
                await conversation.save().catch(() => { });
              }
            }
            currentNodeId = null;
          } else {
            currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          }
          break;
        }

        case 'ai_respond': {
          const config = currentNode.data || {};
          let answerText = 'Thank you for reaching out. An agent will respond shortly.';
          let stepStatus: 'success' | 'failed' = 'success';
          const aiQuery = this.interpolateString(
            config.systemPrompt ? `${config.systemPrompt}\n${messageBody}` : messageBody || 'Assist customer',
            ctx,
          );

          if (config.useKnowledgeBase !== false) {
            try {
              const ragRes = await this.executeWithTimeout(
                this.ragService.queryKnowledgeBase(
                  workspaceId,
                  aiQuery,
                  conversation?._id ? conversation._id.toString() : undefined,
                ),
                10000,
                { answer: answerText, sources: [], confidenceScore: 0 },
              );
              if (ragRes && ragRes.answer) {
                answerText = ragRes.answer;
              }
            } catch (err: any) {
              stepStatus = 'failed';
              this.logger.error(`RAG query error in flow node ${currentNode.id}: ${err.message}`);
            }
          }

          this.logger.log(
            `[Flow Simulation] , isSimulation: ${isSimulation} and contact phone: ${contact?.phone} AI response: ${answerText}`,
          );
          if (!isSimulation && contact?.phone) {
            try {
              await this.executeWithTimeout(
                this.messagesService.sendTextMessage(workspaceId, {
                  to: contact.phone,
                  body: answerText,
                }),
                10000,
                null,
              );
            } catch (err: any) {
              stepStatus = 'failed';
              this.logger.error(
                `Failed to dispatch Meta WhatsApp AI response for flow node ${currentNode.id}: ${err.message}`,
              );
            }
          }

          actionsTaken.push(`ai_respond: ${answerText}`);
          executionLog.push({
            nodeId: currentNode.id,
            type: 'ai_respond',
            label: nodeLabel,
            status: stepStatus,
            durationMs: Date.now() - stepStartTime,
            detail: isSimulation
              ? `[Simulation] Generated AI answer: "${answerText.substring(0, 60)}..."`
              : `Generated AI answer: "${answerText.substring(0, 60)}..."`,
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        case 'action': {
          const config = currentNode.data || {};
          const actionType = config.actionType || 'add_tag';
          const tagName = config.tagName || 'automated_flow';

          if (actionType === 'add_tag') {
            const currentTags: string[] = (contact as any).tags || [];
            if (!currentTags.includes(tagName)) {
              currentTags.push(tagName);
              (contact as any).tags = currentTags;
              if (typeof (contact as any).save === 'function') {
                await (contact as any).save();
              }
            }
            ctx.contact.tags = [...currentTags];
          } else if (actionType === 'remove_tag') {
            const currentTags: string[] = (contact as any).tags || [];
            (contact as any).tags = currentTags.filter((t) => t !== tagName);
            if (typeof (contact as any).save === 'function') {
              await (contact as any).save();
            }
            ctx.contact.tags = [...(contact as any).tags];
          } else if (actionType === 'update_lead_status' || actionType === 'lead_status') {
            const newStatus = this.interpolateString(config.leadStatus || config.status || 'qualified', ctx);
            const previousStatus = (contact as any).leadStatus || 'new';
            (contact as any).leadStatus = newStatus;
            if (typeof (contact as any).save === 'function') {
              await (contact as any).save();
            }
            ctx.contact.leadStatus = newStatus;

            if (!isSimulation && this.dispatcher) {
              this.dispatcher
                .dispatchEvent(workspaceId, 'lead.status_changed', {
                  contactId: contact._id?.toString(),
                  phone: contact.phone,
                  name: contact.name,
                  fromStatus: previousStatus,
                  toStatus: newStatus,
                  flowId: flow._id.toString(),
                  flowName: flow.name,
                })
                .catch((err) =>
                  this.logger.error(`[FlowEngine] Dispatcher (lead.status_changed) error: ${err.message}`),
                );
            }
          } else if (actionType === 'set_variable' && config.variableName) {
            const val = this.interpolateString(String(config.variableValue ?? ''), ctx);
            ctx.vars[config.variableName] = val;
          } else if (actionType === 'dispatch_webhook' && !isSimulation && this.dispatcher) {
            const eventName = (config.webhookEvent || 'flow.executed') as OutboundWebhookEventType;
            const res = await this.dispatcher
              .dispatchEvent(
                workspaceId,
                eventName,
                {
                  executionId,
                  flowId: flow._id.toString(),
                  flowName: flow.name,
                  contact: ctx.contact,
                  variables: ctx.vars,
                  api: ctx.api,
                },
                {
                  targetWebhookIds: config.targetWebhookIds || combinedTargetWebhookIds,
                  externalWebhookUrls: config.externalWebhookUrls || combinedExternalUrls,
                  includeSubscribed: !(config.targetWebhookIds?.length || combinedTargetWebhookIds.length),
                },
              )
              .catch(() => null);
            if (res?.deliveries) {
              webhookDeliveries.push(...res.deliveries);
            }
          }

          actionsTaken.push(
            `action_${actionType}: ${config.leadStatus || config.status || config.variableName || tagName}`,
          );
          executionLog.push({
            nodeId: currentNode.id,
            type: 'action',
            label: nodeLabel,
            status: 'success',
            durationMs: Date.now() - stepStartTime,
            detail: `Applied contact action ${actionType}: ${config.leadStatus || config.status || config.variableName || tagName}`,
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        case 'human_handoff': {
          const config = currentNode.data || {};
          const reason = this.interpolateString(
            config.reason || 'Escalated by automation workflow',
            ctx,
          );

          conversation.sentiment = 'urgent';
          if (typeof conversation.save === 'function') {
            await conversation.save();
          }

          this.socketGateway.emitToWorkspace(workspaceId, 'escalation.alert', {
            messageId: conversation._id?.toString(),
            conversationId: conversation._id?.toString(),
            sentiment: 'urgent',
            body: `Flow Escalation: ${reason} (User input: "${messageBody}")`,
            timestamp: new Date(),
          });

          actionsTaken.push(`human_handoff: ${reason}`);
          executionLog.push({
            nodeId: currentNode.id,
            type: 'human_handoff',
            label: nodeLabel,
            status: 'success',
            durationMs: Date.now() - stepStartTime,
            detail: `Escalated conversation to human agent: ${reason}`,
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        case 'send_whatsapp_flow': {
          const config = currentNode.data || {};
          const whatsappFlowId = config.whatsappFlowId;
          let stepStatus: 'success' | 'failed' = 'success';
          let detailMsg = '';

          if (!isSimulation && contact?.phone && whatsappFlowId && this.whatsappFlowsService) {
            try {
              await this.executeWithTimeout(
                this.whatsappFlowsService.dispatchFlow(workspaceId, whatsappFlowId, {
                  to: contact.phone,
                  dispatchType: config.dispatchType || 'interactive',
                  headerText: config.headerText,
                  bodyText: config.bodyText || config.messageText || 'Please complete our interactive form:',
                  footerText: config.footerText,
                  ctaText: config.ctaText || 'Open Form',
                  templateName: config.templateName,
                  languageCode: config.languageCode,
                  automationFlowId: flow._id.toString(),
                }),
                10000,
                null,
              );
              detailMsg = `Dispatched WhatsApp Flow (${config.flowName || whatsappFlowId})`;
            } catch (err: any) {
              stepStatus = 'failed';
              detailMsg = `Failed dispatching WhatsApp Flow: ${err.message}`;
              this.logger.error(`[FlowExecutionEngine] ${detailMsg}`);
            }
          } else {
            detailMsg = `[Simulation] Dispatched WhatsApp Flow (${config.flowName || whatsappFlowId || 'Unconfigured'})`;
          }

          actionsTaken.push(`send_whatsapp_flow: ${whatsappFlowId || 'none'}`);
          executionLog.push({
            nodeId: currentNode.id,
            type: 'send_whatsapp_flow',
            label: nodeLabel,
            status: stepStatus,
            durationMs: Date.now() - stepStartTime,
            detail: detailMsg,
          });

          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }

        default: {
          currentNodeId = this.getNextNodeId(flow, currentNode.id, null);
          break;
        }
      }
    }

    // Dispatch final flow.executed event to flow-level / trigger-level / subscribed webhooks
    if (!isSimulation && this.dispatcher && (triggeredBy === 'api' || combinedTargetWebhookIds.length > 0 || combinedExternalUrls.length > 0)) {
      try {
        const execDispatch = await this.dispatcher.dispatchEvent(
          workspaceId,
          'flow.executed',
          {
            executionId,
            flowId: flow._id.toString(),
            flowName: flow.name,
            triggeredBy,
            recipientPhone: ctx.contact.phone,
            nodesExecuted: Array.from(visitedNodes),
            actionsTaken,
            variables: ctx.vars,
            apiResponses,
          },
          combinedTargetWebhookIds.length || combinedExternalUrls.length
            ? {
              targetWebhookIds: combinedTargetWebhookIds,
              externalWebhookUrls: combinedExternalUrls,
              includeSubscribed: true,
            }
            : undefined,
        );
        if (execDispatch?.deliveries) {
          webhookDeliveries.push(...execDispatch.deliveries);
        }
      } catch (err: any) {
        this.logger.error(`[FlowEngine] Dispatcher (flow.executed) error: ${err.message}`);
      }
    }

    const completedAt = new Date().toISOString();
    const hasFailedStep = executionLog.some(
      (step) => step.status === 'failed' || step.status === 'timeout',
    );
    const result: FlowExecutionResult = {
      executionId,
      status: hasFailedStep ? 'partial' : 'completed',
      executed: true,
      flowId: flow._id.toString(),
      flowName: flow.name,
      triggeredBy,
      recipientPhone: ctx.contact.phone || undefined,
      nodesExecuted: Array.from(visitedNodes),
      actionsTaken,
      variables: ctx.vars,
      apiResponses,
      webhookDeliveries,
      executionLog,
      ...(awaitingResponse ? { awaitingResponse, awaitingNodeId, interactiveOptions } : {}),
      startedAt,
      completedAt,
    };

    await this.recordExecution(workspaceId, flow._id.toString(), result);

    if (this.traceService) {
      await this.traceService.updateTraceMeta(undefined, {
        flowId: flow._id.toString(),
      });
      await this.traceService.recordStep({
        stage: 'flow_engine',
        name: `Execute Automation Flow: "${flow.name}"`,
        component: 'FlowExecutionEngine',
        status: hasFailedStep ? 'warning' : 'success',
        summary: `Executed ${visitedNodes.size} node(s): ${actionsTaken.join(', ') || 'completed'}`,
        input: {
          flowId: flow._id.toString(),
          flowName: flow.name,
          triggeredBy,
          messageBody,
          initialVars,
        },
        output: {
          executionId,
          status: result.status,
          nodesExecuted: result.nodesExecuted,
          actionsTaken: result.actionsTaken,
          variables: result.variables,
          awaitingResponse: result.awaitingResponse || false,
        },
      });
      for (const nodeStep of executionLog) {
        const matchedApi = apiResponses.find((a) => a.nodeId === nodeStep.nodeId);
        await this.traceService.recordStep({
          stage: 'flow_node',
          name: `Flow Node [${nodeStep.type}]: ${nodeStep.label}`,
          component: 'FlowExecutionEngine',
          status:
            nodeStep.status === 'failed' || nodeStep.status === 'timeout'
              ? 'failed'
              : 'success',
          durationMs: nodeStep.durationMs ?? null,
          summary: nodeStep.detail || null,
          input: matchedApi
            ? { method: matchedApi.method, url: matchedApi.url, nodeId: nodeStep.nodeId }
            : { nodeId: nodeStep.nodeId, type: nodeStep.type },
          output: matchedApi || nodeStep.output || { detail: nodeStep.detail },
          error: matchedApi?.error || null,
          metadata: { nodeId: nodeStep.nodeId, nodeType: nodeStep.type },
        });
      }
    }

    return result;
  }

  /**
   * Executes a live API call test from Flow Builder / Campaign Builder before saving,
   * reusing executeApiCallConfig (SSRF-protected) and extracting flattened JSON paths
   * for 1-click response variable mapping. Never throws on external errors.
   */
  async testApiCall(
    config: Record<string, any> & { sampleVariables?: Record<string, any> },
  ): Promise<TestApiCallResult> {
    const method = String(config?.method || 'GET').toUpperCase();
    try {
      const sampleVars =
        config?.sampleVariables && typeof config.sampleVariables === 'object'
          ? config.sampleVariables
          : {};
      const apiResult = await this.executeApiCallConfig(config || {}, sampleVars);
      const extractedPaths = this.extractJsonLeafPaths(apiResult.data, 40);

      return {
        ok: apiResult.ok,
        statusCode: apiResult.statusCode,
        latencyMs: apiResult.durationMs,
        method: apiResult.method,
        url: apiResult.url,
        rawResponse: apiResult.data,
        rawBody: apiResult.rawBody,
        mappedVariables: apiResult.mappedVariables,
        extractedPaths,
        ...(apiResult.error ? { error: apiResult.error } : {}),
      };
    } catch (err: any) {
      return {
        ok: false,
        statusCode: null,
        latencyMs: 0,
        method,
        url: String(config?.url || ''),
        rawResponse: null,
        rawBody: '',
        mappedVariables: {},
        extractedPaths: [],
        error: err?.message || 'API call test failed',
      };
    }
  }

  /**
   * Executes an external HTTP / API request node configuration with SSRF safety,
   * auth headers (Bearer, API Key, Basic, Custom), {{variable}} interpolation,
   * timeout protection, and response mapping into {{api.*}} / {{vars.*}}.
   */
  async executeApiCallConfig(
    config: Record<string, any>,
    contextOrVars: FlowExecutionContext | Record<string, any> = {},
  ): Promise<ApiCallNodeResult> {
    const startTime = Date.now();
    const ctx: FlowExecutionContext = this.isFlowExecutionContext(contextOrVars)
      ? contextOrVars
      : {
        contact: {
          phone:
            contextOrVars.contactPhone ||
            contextOrVars.recipientPhone ||
            contextOrVars.phone ||
            '',
          name:
            contextOrVars.customerName ||
            contextOrVars.recipientName ||
            contextOrVars.name ||
            '',
        },
        message: { body: contextOrVars.inputMessage || contextOrVars.message || '' },
        trigger: { ...contextOrVars },
        vars: { ...contextOrVars },
        api: {},
      };

    const method = String(config.method || 'GET').toUpperCase();
    const rawUrl = this.interpolateString(String(config.url || ''), ctx).trim();

    if (!rawUrl) {
      return {
        ok: false,
        statusCode: null,
        data: null,
        rawBody: '',
        mappedVariables: {},
        durationMs: Date.now() - startTime,
        url: '',
        method,
        error: 'API request URL is required',
      };
    }

    let finalUrl = rawUrl;
    try {
      const parsed = new URL(rawUrl);
      if (config.queryParams && typeof config.queryParams === 'object') {
        for (const [k, v] of Object.entries(config.queryParams)) {
          if (k) {
            parsed.searchParams.set(k, this.interpolateString(String(v ?? ''), ctx));
          }
        }
      }
      finalUrl = parsed.toString();
      await assertSafeExternalUrl(finalUrl);
    } catch (err: any) {
      const errMsg = err?.message || 'Invalid or blocked URL';
      ctx.api = {
        ok: false,
        status: 0,
        statusCode: 0,
        body: null,
        data: null,
        error: errMsg,
      };
      return {
        ok: false,
        statusCode: null,
        data: null,
        rawBody: '',
        mappedVariables: {},
        durationMs: Date.now() - startTime,
        url: finalUrl,
        method,
        error: errMsg,
      };
    }

    // Build headers & authentication
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (config.headers && typeof config.headers === 'object') {
      for (const [key, val] of Object.entries(config.headers)) {
        if (key) {
          headers[key] = this.interpolateString(String(val ?? ''), ctx);
        }
      }
    }

    const authType = config.authType || 'none';
    if (authType === 'bearer' && config.authToken) {
      headers['Authorization'] = `Bearer ${this.interpolateString(String(config.authToken), ctx)}`;
    } else if (authType === 'api_key') {
      const headerName = (config.apiKeyHeader || 'x-api-key').trim();
      const keyVal = this.interpolateString(String(config.apiKeyValue || config.authToken || ''), ctx);
      if (keyVal) {
        headers[headerName] = keyVal;
      }
    } else if (authType === 'basic') {
      const user = this.interpolateString(String(config.basicUsername || ''), ctx);
      const pass = this.interpolateString(String(config.basicPassword || ''), ctx);
      headers['Authorization'] = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    } else if (authType === 'custom' && config.apiKeyHeader) {
      const headerName = String(config.apiKeyHeader).trim();
      const keyVal = this.interpolateString(String(config.apiKeyValue || config.authToken || ''), ctx);
      if (headerName && keyVal && !headers[headerName]) {
        headers[headerName] = keyVal;
      }
    }

    let requestBody: string | undefined;
    if (!['GET', 'HEAD'].includes(method) && config.body !== undefined && config.body !== null && config.body !== '') {
      if (typeof config.body === 'object') {
        const interpolatedObj = this.interpolateValue(config.body, ctx);
        requestBody = JSON.stringify(interpolatedObj);
        if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
          headers['Content-Type'] = 'application/json';
        }
      } else {
        requestBody = this.interpolateString(String(config.body), ctx);
        if (
          !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type') &&
          (requestBody.trim().startsWith('{') || requestBody.trim().startsWith('['))
        ) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 10000, 500), 30000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let statusCode: number | null = null;
    let ok = false;
    let rawBody = '';
    let parsedData: any = null;
    let error: string | undefined;

    try {
      const response = await fetch(finalUrl, {
        method,
        headers,
        body: requestBody,
        redirect: 'manual',
        signal: controller.signal,
      });

      statusCode = response.status;
      ok = response.ok;
      rawBody = await response.text();
      parsedData = this.safeJsonParse(rawBody, rawBody);

      if (!ok) {
        error = `HTTP ${statusCode}`;
      }
    } catch (err: any) {
      error = err?.name === 'AbortError' ? `Timeout after ${timeoutMs}ms` : err?.message || 'HTTP request failed';
    } finally {
      clearTimeout(timer);
    }

    const mappedVariables: Record<string, any> = {};
    const apiSnapshot: Record<string, any> = {
      ok,
      status: statusCode,
      statusCode,
      body: parsedData,
      data: parsedData,
      rawBody,
      error,
    };

    if (config.saveResponseAs && typeof config.saveResponseAs === 'string') {
      const ns = config.saveResponseAs.trim();
      if (ns) {
        ctx.vars[ns] = parsedData;
        mappedVariables[ns] = parsedData;
      }
    }

    const mappingConfig = {
      ...(config.responseMappings && typeof config.responseMappings === 'object' ? config.responseMappings : {}),
      ...(config.responseMapping && typeof config.responseMapping === 'object' ? config.responseMapping : {}),
    };

    if (Object.keys(mappingConfig).length > 0) {
      for (const [varName, jsonPath] of Object.entries(mappingConfig)) {
        if (!varName || !jsonPath) continue;
        let extracted = this.resolvePath(parsedData, String(jsonPath));
        if (extracted === undefined) {
          extracted = this.resolvePath(apiSnapshot, String(jsonPath));
        }
        mappedVariables[varName] = extracted;
        ctx.vars[varName] = extracted;
        apiSnapshot[varName] = extracted;
      }
    }

    ctx.api = apiSnapshot;

    return {
      ok,
      statusCode,
      data: parsedData,
      rawBody,
      mappedVariables,
      durationMs: Date.now() - startTime,
      url: finalUrl,
      method,
      error,
    };
  }

  /**
   * Evaluates a condition node against message, sentiment, API status, or context variables.
   */
  private evaluateConditionNode(
    config: Record<string, any>,
    ctx: FlowExecutionContext,
    messageBody: string,
    sentiment: string,
  ): string {
    if (config.conditionType === 'keyword_match' && config.value) {
      const matches = messageBody.toLowerCase().includes(String(config.value).toLowerCase().trim());
      return matches ? 'true' : 'false';
    }

    if (config.conditionType === 'api_status') {
      const status = ctx.api?.statusCode;
      if (config.value !== undefined && config.value !== '') {
        const expected = String(config.value).trim();
        const op = config.operator || 'equals';
        if (op === 'equals') return String(status) === expected ? 'true' : 'false';
        if (op === 'not_equals') return String(status) !== expected ? 'true' : 'false';
        if (op === 'gt') return Number(status) > Number(expected) ? 'true' : 'false';
        if (op === 'lt') return Number(status) < Number(expected) ? 'true' : 'false';
        if (op === 'in') {
          const list = expected.split(',').map((s) => s.trim());
          return list.includes(String(status)) ? 'true' : 'false';
        }
      }
      return ctx.api?.ok ? 'true' : 'false';
    }

    if (config.conditionType === 'variable' && config.variablePath) {
      const actual = this.resolvePath(ctx, String(config.variablePath));
      const expectedRaw = config.value !== undefined ? this.interpolateString(String(config.value), ctx) : '';
      const op = config.operator || 'equals';

      if (op === 'exists') {
        return actual !== undefined && actual !== null && actual !== '' ? 'true' : 'false';
      }
      if (op === 'equals') {
        return String(actual ?? '').toLowerCase() === expectedRaw.toLowerCase() ? 'true' : 'false';
      }
      if (op === 'not_equals') {
        return String(actual ?? '').toLowerCase() !== expectedRaw.toLowerCase() ? 'true' : 'false';
      }
      if (op === 'contains') {
        return String(actual ?? '').toLowerCase().includes(expectedRaw.toLowerCase()) ? 'true' : 'false';
      }
      if (op === 'in') {
        const candidates = expectedRaw.split(',').map((s) => s.trim().toLowerCase());
        return candidates.includes(String(actual ?? '').toLowerCase()) ? 'true' : 'false';
      }
      if (op === 'gt') {
        return Number(actual) > Number(expectedRaw) ? 'true' : 'false';
      }
      if (op === 'lt') {
        return Number(actual) < Number(expectedRaw) ? 'true' : 'false';
      }
    }

    // Default: Sentiment evaluation route
    return sentiment;
  }

  private getExplicitEdgeTarget(flow: Flow, sourceNodeId: string, routeLabel: string): string | null {
    if (!routeLabel) return null;
    const edges = flow.edges.filter((e: any) => e.source === sourceNodeId);
    const routeLower = routeLabel.toLowerCase().trim();
    const matched = edges.find((e: any) => {
      if (!e.label) return false;
      const edgeLabelLower = e.label.toLowerCase().trim();
      if (edgeLabelLower === routeLower || edgeLabelLower.includes(routeLower)) return true;
      if (routeLower === 'success' && /^(true|yes|success|ok|pass|2xx)/.test(edgeLabelLower)) return true;
      if (routeLower === 'error' && /^(false|no|error|fail|failed)/.test(edgeLabelLower)) return true;
      return false;
    });
    return matched ? matched.target : null;
  }

  /**
   * Resolves the target node from an awaiting interactive Message node based on tapped button/list ID or text.
   */
  private resolveInteractiveBranchNode(
    flow: Flow,
    waitingNode: any,
    inboundText: string,
    explicitButtonId?: string,
    isTimedOut?: boolean,
  ): any | null {
    const edges = (flow.edges || []).filter((e: any) => e.source === waitingNode.id);
    if (edges.length === 0) return null;

    if (isTimedOut) {
      const timeoutEdge = edges.find(
        (e: any) =>
          e.sourceHandle === 'timeout' || String(e.label || '').toLowerCase() === 'timeout',
      );
      if (timeoutEdge) {
        return (flow.nodes || []).find((n: any) => n.id === timeoutEdge.target) || null;
      }
    }

    const inputNorm = String(inboundText || '').trim().toLowerCase();
    const idNorm = String(explicitButtonId || '').trim().toLowerCase();
    const data = waitingNode.data || {};
    const candidates: Array<{ id: string; title: string }> = [
      ...(Array.isArray(data.buttons) ? data.buttons : []),
      ...(Array.isArray(data.listSections)
        ? data.listSections.flatMap((s: any) => (Array.isArray(s.rows) ? s.rows : []))
        : []),
    ];

    const matchedOption = candidates.find((opt) => {
      const oid = String(opt.id || '').trim().toLowerCase();
      const otitle = String(opt.title || '').trim().toLowerCase();
      return (idNorm && oid === idNorm) || (inputNorm && (otitle === inputNorm || oid === inputNorm));
    });

    if (matchedOption) {
      const edgeByHandle = edges.find(
        (e: any) =>
          String(e.sourceHandle || '').toLowerCase() === String(matchedOption.id || '').toLowerCase() ||
          String(e.label || '').trim().toLowerCase() === String(matchedOption.title || '').trim().toLowerCase(),
      );
      if (edgeByHandle) {
        return (flow.nodes || []).find((n: any) => n.id === edgeByHandle.target) || null;
      }
    }

    if (idNorm) {
      const byExplicitHandle = edges.find(
        (e: any) => String(e.sourceHandle || '').toLowerCase() === idNorm,
      );
      if (byExplicitHandle) {
        return (flow.nodes || []).find((n: any) => n.id === byExplicitHandle.target) || null;
      }
    }

    const fallbackId = this.getNextNodeId(flow, waitingNode.id, inboundText || 'default');
    return fallbackId ? (flow.nodes || []).find((n: any) => n.id === fallbackId) || null : null;
  }

  /**
   * Resolves the next node ID based on edge definitions, sourceHandle, and route label match
   */
  private getNextNodeId(flow: Flow, sourceNodeId: string, routeLabel: string | null): string | null {
    const edges = flow.edges.filter((e: any) => e.source === sourceNodeId);
    if (edges.length === 0) return null;

    if (routeLabel) {
      const routeLower = routeLabel.toLowerCase().trim();
      const byHandle = edges.find(
        (e: any) => e.sourceHandle && String(e.sourceHandle).toLowerCase().trim() === routeLower,
      );
      if (byHandle) return byHandle.target;

      // Try exact or substring match
      const matchedEdge = edges.find((e: any) => {
        if (!e.label) return false;
        const edgeLabelLower = e.label.toLowerCase().trim();
        if (edgeLabelLower.includes(routeLower) || routeLower.includes(edgeLabelLower)) return true;
        // Synonym checks for boolean condition routing
        if (
          (routeLower === 'true' || routeLower === 'positive' || routeLower === 'success') &&
          /^(true|yes|match|matched|positive|pass|success|ok)/.test(edgeLabelLower)
        ) {
          return true;
        }
        if (
          (routeLower === 'false' || routeLower === 'negative' || routeLower === 'error') &&
          /^(false|no|unmatched|negative|fail|error|failed)/.test(edgeLabelLower)
        ) {
          return true;
        }
        if (routeLower === 'urgent' && /urgent|escalate/.test(edgeLabelLower)) return true;
        return false;
      });
      if (matchedEdge) return matchedEdge.target;
    }

    // Default fallback to first outgoing edge or edge labeled 'default'
    const defaultEdge =
      edges.find(
        (e: any) =>
          e.sourceHandle === 'default' ||
          e.sourceHandle === 'start' ||
          e.label?.toLowerCase() === 'default',
      ) || edges[0];
    return defaultEdge ? defaultEdge.target : null;
  }

  private async recordExecution(
    workspaceId: string,
    flowId: string,
    result: FlowExecutionResult,
  ): Promise<void> {
    if (!result.executionId) return;

    if (this.executionHistory.size >= MAX_EXECUTION_HISTORY) {
      const oldestKey = this.executionHistory.keys().next().value;
      if (oldestKey) this.executionHistory.delete(oldestKey);
    }
    this.executionHistory.set(`${workspaceId}:${result.executionId}`, {
      ...result,
      workspaceId,
    });

    try {
      if (typeof this.flowModel?.updateOne === 'function') {
        await this.flowModel.updateOne(
          { _id: flowId, workspaceId },
          { $push: { recentExecutions: { $each: [result], $slice: -20 } } },
        );
      }
    } catch {
      // Non-fatal in mocked or read-only contexts
    }
  }

  private isFlowExecutionContext(obj: any): obj is FlowExecutionContext {
    return (
      obj &&
      typeof obj === 'object' &&
      'contact' in obj &&
      'message' in obj &&
      'vars' in obj &&
      'api' in obj
    );
  }

  private interpolateString(template: string, ctx: FlowExecutionContext): string {
    if (!template || typeof template !== 'string') return '';
    return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawPath: string) => {
      const key = rawPath.trim();
      let val = this.resolvePath(ctx, key);
      if (val === undefined) val = this.resolvePath(ctx.vars, key);
      if (val === undefined) val = this.resolvePath(ctx.trigger, key);
      if (val === undefined) val = this.resolvePath(ctx.api, key);
      if (val === undefined && key === 'name') val = ctx.contact.name;
      if (val === undefined && key === 'phone') val = ctx.contact.phone;
      if (val === undefined || val === null) return '';
      if (typeof val === 'object') return JSON.stringify(val);
      return String(val);
    });
  }

  private interpolateValue(value: any, ctx: FlowExecutionContext): any {
    if (typeof value === 'string') {
      return this.interpolateString(value, ctx);
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.interpolateValue(item, ctx));
    }
    if (value && typeof value === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = this.interpolateValue(v, ctx);
      }
      return out;
    }
    return value;
  }

  private resolvePath(obj: any, path: string): any {
    if (obj === null || obj === undefined || !path) return undefined;
    const normalized = path.replace(/^\$\.?/, '').replace(/\[(\d+)\]/g, '.$1');
    const segments = normalized.split('.').filter(Boolean);
    let current = obj;
    for (const seg of segments) {
      if (current === null || current === undefined || typeof current !== 'object') {
        return undefined;
      }
      current = current[seg];
    }
    return current;
  }

  private safeJsonParse(raw: string, fallback: any): any {
    if (!raw || typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return fallback;
    try {
      return JSON.parse(trimmed);
    } catch {
      return fallback;
    }
  }

  /**
   * Flattens JSON object/array leaf values into up to `maxPaths` path descriptors
   * so UI editors can offer 1-click response field mapping.
   */
  extractJsonLeafPaths(data: any, maxPaths = 40): ExtractedJsonPath[] {
    if (data === null || data === undefined || typeof data !== 'object') {
      return [];
    }

    const results: ExtractedJsonPath[] = [];
    const usedKeys = new Set<string>();

    const toSuggestedKey = (rawPath: string): string => {
      let key = rawPath
        .replace(/\[(\d+)\]/g, '_$1')
        .replace(/[^a-zA-Z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');
      if (!key) key = 'value';
      if (/^\d/.test(key)) key = `item_${key}`;
      if (!usedKeys.has(key)) {
        usedKeys.add(key);
        return key;
      }
      let idx = 2;
      while (usedKeys.has(`${key}_${idx}`)) idx++;
      const unique = `${key}_${idx}`;
      usedKeys.add(unique);
      return unique;
    };

    const formatPreview = (val: any): string => {
      if (val === null) return 'null';
      if (typeof val === 'string') {
        const clipped = val.length > 77 ? `${val.slice(0, 77)}...` : val;
        return JSON.stringify(clipped);
      }
      if (typeof val === 'number' || typeof val === 'boolean') return String(val);
      if (Array.isArray(val)) return '[]';
      return '{}';
    };

    const pushLeaf = (path: string, value: any, type: ExtractedJsonPath['type']) => {
      if (results.length >= maxPaths || !path) return;
      results.push({
        path,
        suggestedKey: toSuggestedKey(path),
        preview: formatPreview(value),
        type,
      });
    };

    const visit = (node: any, prefix: string, depth: number) => {
      if (results.length >= maxPaths || depth > 8) return;

      if (node === null) {
        pushLeaf(prefix, null, 'null');
        return;
      }

      if (typeof node !== 'object') {
        const t = typeof node;
        if (t === 'string' || t === 'number' || t === 'boolean') {
          pushLeaf(prefix, node, t);
        }
        return;
      }

      if (Array.isArray(node)) {
        const lenPath = prefix ? `${prefix}.length` : 'length';
        pushLeaf(lenPath, node.length, 'number');
        const limit = Math.min(node.length, 3);
        for (let i = 0; i < limit && results.length < maxPaths; i++) {
          const itemPath = prefix ? `${prefix}[${i}]` : `[${i}]`;
          visit(node[i], itemPath, depth + 1);
        }
        return;
      }

      const entries = Object.entries(node);
      if (entries.length === 0) {
        pushLeaf(prefix, {}, 'object');
        return;
      }

      for (const [k, v] of entries) {
        if (results.length >= maxPaths) break;
        const nextPath = prefix ? `${prefix}.${k}` : k;
        visit(v, nextPath, depth + 1);
      }
    };

    visit(data, '', 0);
    return results;
  }

  /**
   * Ensures execution history items always expose consistent UI-ready trace fields.
   */
  private normalizeExecutionTrace(trace: FlowExecutionResult): FlowExecutionResult {
    const executionLog = Array.isArray(trace.executionLog) ? trace.executionLog : [];
    const hasFailedStep = executionLog.some(
      (step) => step.status === 'failed' || step.status === 'timeout',
    );
    const derivedStatus: FlowExecutionStatus = trace.status
      ? trace.status
      : !trace.executed
        ? trace.reason === 'cycle_detected' || trace.reason === 'subscription_locked'
          ? 'failed'
          : 'skipped'
        : hasFailedStep
          ? 'partial'
          : 'completed';

    return {
      ...trace,
      status: derivedStatus,
      nodesExecuted: Array.isArray(trace.nodesExecuted) ? trace.nodesExecuted : [],
      actionsTaken: Array.isArray(trace.actionsTaken) ? trace.actionsTaken : [],
      variables: trace.variables && typeof trace.variables === 'object' ? trace.variables : {},
      apiResponses: Array.isArray(trace.apiResponses)
        ? trace.apiResponses.map((r) => ({
          ...r,
          latencyMs: r.latencyMs ?? r.durationMs,
        }))
        : [],
      webhookDeliveries: Array.isArray(trace.webhookDeliveries) ? trace.webhookDeliveries : [],
      executionLog,
    };
  }

  /**
   * Performs DFS cycle detection across flow nodes and edges.
   * Returns true if a cycle exists in the directed graph.
   */
  hasCycle(nodes: any[], edges: any[]): boolean {
    if (!nodes || nodes.length === 0 || !edges || edges.length === 0) return false;

    const adj = new Map<string, string[]>();
    for (const node of nodes) {
      adj.set(node.id, []);
    }
    for (const edge of edges) {
      if (adj.has(edge.source)) {
        adj.get(edge.source)!.push(edge.target);
      }
    }

    const visited = new Set<string>();
    const recStack = new Set<string>();

    const dfs = (nodeId: string): boolean => {
      visited.add(nodeId);
      recStack.add(nodeId);

      const neighbors = adj.get(nodeId) || [];
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor)) {
          if (dfs(neighbor)) return true;
        } else if (recStack.has(neighbor)) {
          return true;
        }
      }

      recStack.delete(nodeId);
      return false;
    };

    for (const node of nodes) {
      if (!visited.has(node.id)) {
        if (dfs(node.id)) return true;
      }
    }

    return false;
  }

  /**
   * Guards asynchronous step invocations with a maximum timeout.
   */
  private async executeWithTimeout<T>(promise: Promise<T>, timeoutMs = 10000, fallback: T): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeoutPromise = new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        this.logger.warn(`[FlowExecutionEngine] Step execution timed out after ${timeoutMs}ms`);
        resolve(fallback);
      }, timeoutMs);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
  }
}
