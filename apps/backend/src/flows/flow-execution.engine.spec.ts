import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { FlowExecutionEngine } from './flow-execution.engine.js';
import { Flow } from '../database/schemas/flow.schema.js';
import { Message } from '../database/schemas/message.schema.js';
import { Contact } from '../database/schemas/contact.schema.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { RagService } from '../ai/rag.service.js';
import { MessagesService } from '../messages/messages.service.js';
import { OutboundWebhookDispatcher } from '../outbound-webhooks/outbound-webhook.dispatcher.js';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret' },
}));


describe('FlowExecutionEngine', () => {
  let engine: FlowExecutionEngine;
  let mockFlowModel: any;
  let mockMessageModel: any;
  let mockContactModel: any;
  let mockConversationModel: any;
  let mockSocketGateway: any;
  let mockRagService: any;
  let mockMessagesService: any;
  let mockDispatcher: any;

  const mockWorkspaceId = '507f1f77bcf86cd799439011';
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    mockFlowModel = {
      findOne: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockResolvedValue([]),
      }),
    };
    mockMessageModel = {
      create: jest.fn().mockImplementation((dto) => Promise.resolve({ _id: 'msg_123', ...dto })),
    };
    mockContactModel = {};
    mockConversationModel = {};

    mockSocketGateway = {
      emitToWorkspace: jest.fn(),
    };

    mockRagService = {
      queryKnowledgeBase: jest.fn().mockResolvedValue({
        answer: 'Our pricing starts at $49/month.',
        confidenceScore: 0.95,
      }),
    };

    mockMessagesService = {
      sendTextMessage: jest.fn().mockResolvedValue({}),
      sendInteractiveButtonsMessage: jest.fn().mockResolvedValue({}),
      sendInteractiveListMessage: jest.fn().mockResolvedValue({}),
    };

    mockDispatcher = {
      dispatchEvent: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FlowExecutionEngine,
        { provide: getModelToken(Flow.name), useValue: mockFlowModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: RagService, useValue: mockRagService },
        { provide: MessagesService, useValue: mockMessagesService },
        { provide: OutboundWebhookDispatcher, useValue: mockDispatcher },
      ],
    }).compile();

    engine = module.get<FlowExecutionEngine>(FlowExecutionEngine);
  });

  it('should be defined', () => {
    expect(engine).toBeDefined();
  });

  it('should return executed=false if no active flow exists', async () => {
    mockFlowModel.find.mockReturnValue({
      sort: jest.fn().mockResolvedValue([]),
    });
    const mockConv: any = { _id: 'conv_1' };
    const mockContact: any = { _id: 'contact_1' };

    const result = await engine.executeFlowForInboundMessage(mockWorkspaceId, mockConv, mockContact, 'Hello');
    expect(result.executed).toBe(false);
    expect(result.reason).toBe('no_active_flow');
  });

  it('should execute trigger -> send_message -> action nodes in sequence', async () => {
    const mockActiveFlow = {
      _id: 'flow_123',
      name: 'Welcome Flow',
      active: true,
      nodes: [
        { id: '1', type: 'trigger', data: { label: 'Inbound', triggerType: 'any_message' }, position: { x: 0, y: 0 } },
        { id: '2', type: 'send_message', data: { label: 'Send Welcome', messageText: 'Welcome to NotifyIQ!' }, position: { x: 0, y: 100 } },
        { id: '3', type: 'action', data: { label: 'Tag Lead', actionType: 'add_tag', tagName: 'new_lead' }, position: { x: 0, y: 200 } },
      ],
      edges: [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3' },
      ],
    };

    mockFlowModel.find.mockReturnValue({
      sort: jest.fn().mockResolvedValue([mockActiveFlow]),
    });
    const mockConv: any = { _id: 'conv_123', sentiment: 'neutral', save: jest.fn() };
    const mockContact: any = { _id: 'contact_123', phone: '+919876543210', tags: [], save: jest.fn().mockResolvedValue(true) };

    const result = await engine.executeFlowForInboundMessage(mockWorkspaceId, mockConv, mockContact, 'Hello there');

    expect(result.executed).toBe(true);
    expect(result.nodesExecuted).toEqual(['1', '2', '3']);
    expect(result.actionsTaken).toContain('sent_message: Welcome to NotifyIQ!');
    expect(result.actionsTaken).toContain('action_add_tag: new_lead');
    expect(mockMessagesService.sendTextMessage).toHaveBeenCalledWith(mockWorkspaceId, {
      to: '+919876543210',
      body: 'Welcome to NotifyIQ!',
    });
  });

  it('should evaluate condition node routes based on sentiment match', async () => {
    const mockConditionalFlow = {
      _id: 'flow_456',
      name: 'Sentiment Router Flow',
      active: true,
      nodes: [
        { id: '1', type: 'trigger', data: { label: 'Inbound' }, position: { x: 0, y: 0 } },
        { id: '2', type: 'condition', data: { label: 'Check Sentiment', conditionType: 'sentiment' }, position: { x: 0, y: 100 } },
        { id: '3', type: 'send_message', data: { label: 'Happy Response', messageText: 'Glad to hear that!' }, position: { x: -100, y: 200 } },
        { id: '4', type: 'human_handoff', data: { label: 'Escalate Urgent', reason: 'Angry customer' }, position: { x: 100, y: 200 } },
      ],
      edges: [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3', label: 'positive' },
        { id: 'e2-4', source: '2', target: '4', label: 'urgent' },
      ],
    };

    mockFlowModel.find.mockReturnValue({
      sort: jest.fn().mockResolvedValue([mockConditionalFlow]),
    });
    const mockConv: any = { _id: 'conv_456', sentiment: 'urgent', save: jest.fn().mockResolvedValue(true) };
    const mockContact: any = { _id: 'contact_456', tags: [], save: jest.fn() };

    const result = await engine.executeFlowForInboundMessage(mockWorkspaceId, mockConv, mockContact, 'I am furious!', 'urgent');

    expect(result.executed).toBe(true);
    expect(result.nodesExecuted).toEqual(['1', '2', '4']);
    expect(result.actionsTaken).toContain('human_handoff: Angry customer');
    expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
      mockWorkspaceId,
      'escalation.alert',
      expect.any(Object),
    );
  });

  it('should execute api_call node with Bearer auth, {{var}} interpolation, responseMapping, variable branching, and send_message', async () => {
    const orderLookupFlow = {
      _id: 'flow_order_1',
      workspaceId: mockWorkspaceId,
      name: 'Order Status Flow',
      active: true,
      targetWebhookIds: ['wh_erp_1'],
      nodes: [
        { id: '1', type: 'trigger', data: { label: 'API Trigger', triggerType: 'api_trigger' }, position: { x: 0, y: 0 } },
        {
          id: '2',
          type: 'api_call',
          data: {
            label: 'Fetch Order Details',
            method: 'GET',
            url: 'https://orders.example.com/api/orders/{{trigger.orderId}}',
            authType: 'bearer',
            authToken: 'erp_secret_token',
            responseMapping: {
              orderStatus: 'order.status',
              trackingNumber: 'order.trackingCode',
            },
          },
          position: { x: 0, y: 100 },
        },
        {
          id: '3',
          type: 'condition',
          data: {
            label: 'Check Shipped',
            conditionType: 'variable',
            variablePath: 'vars.orderStatus',
            operator: 'equals',
            value: 'shipped',
          },
          position: { x: 0, y: 200 },
        },
        {
          id: '4',
          type: 'send_message',
          data: {
            label: 'Send Tracking Info',
            messageText: 'Hi {{contact.name}}, order {{trigger.orderId}} is {{vars.orderStatus}}! Tracking: {{vars.trackingNumber}}',
          },
          position: { x: -100, y: 300 },
        },
        {
          id: '5',
          type: 'send_message',
          data: {
            label: 'Send Processing Info',
            messageText: 'Order {{trigger.orderId}} is currently {{vars.orderStatus}}.',
          },
          position: { x: 100, y: 300 },
        },
      ],
      edges: [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3' },
        { id: 'e3-4', source: '3', target: '4', label: 'true' },
        { id: 'e3-5', source: '3', target: '5', label: 'false' },
      ],
    };

    mockFlowModel.findOne.mockResolvedValue(orderLookupFlow);
    mockContactModel.findOne = jest.fn().mockResolvedValue(null);
    mockDispatcher.dispatchEvent.mockResolvedValue({
      event: 'flow.executed',
      deliveredCount: 1,
      failedCount: 0,
      deliveries: [{ webhookId: 'wh_erp_1', url: 'https://erp.example.com/hook', status: 'success', statusCode: 200 }],
    });

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ order: { status: 'shipped', trackingCode: 'TRK-8821' } }),
    });
    global.fetch = fetchMock as any;

    const result = await engine.executeFlowById(mockWorkspaceId, 'flow_order_1', {
      recipientPhone: '+919876543210',
      recipientName: 'Aarav',
      variables: { orderId: 'ORD-551' },
      triggerPayload: { orderId: 'ORD-551' },
    });

    expect(result.executed).toBe(true);
    expect(result.nodesExecuted).toEqual(['1', '2', '3', '4']);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://orders.example.com/api/orders/ORD-551',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer erp_secret_token',
        }),
      }),
    );
    expect(mockMessagesService.sendTextMessage).toHaveBeenCalledWith(mockWorkspaceId, {
      to: '+919876543210',
      body: 'Hi Aarav, order ORD-551 is shipped! Tracking: TRK-8821',
    });
    expect(result.variables?.orderStatus).toBe('shipped');
    expect(result.variables?.trackingNumber).toBe('TRK-8821');
    expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
      mockWorkspaceId,
      'flow.api_completed',
      expect.objectContaining({ flowId: 'flow_order_1', statusCode: 200, ok: true }),
      expect.any(Object),
    );
    expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
      mockWorkspaceId,
      'flow.executed',
      expect.objectContaining({ flowId: 'flow_order_1', recipientPhone: '+919876543210' }),
      expect.any(Object),
    );

    // Inspect stored execution
    const stored = await engine.getExecutionById(mockWorkspaceId, result.executionId!);
    expect(stored.executionId).toBe(result.executionId);
  });

  it('should block SSRF URLs in executeApiCallConfig without invoking fetch', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;

    const res = await engine.executeApiCallConfig(
      {
        method: 'GET',
        url: 'http://169.254.169.254/latest/meta-data/iam',
      },
      {},
    );

    expect(res.ok).toBe(false);
    expect(res.error).toContain('SSRF_BLOCKED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should execute http_request POST with Basic auth and webhook_dispatch node', async () => {
    const productSyncFlow = {
      _id: 'flow_prod_1',
      workspaceId: mockWorkspaceId,
      name: 'Product Sync Flow',
      active: true,
      nodes: [
        { id: '1', type: 'trigger', data: { label: 'API Trigger', triggerType: 'api_trigger' }, position: { x: 0, y: 0 } },
        {
          id: '2',
          type: 'http_request',
          data: {
            label: 'Update External Order',
            method: 'POST',
            url: 'https://shop.example.com/api/orders',
            authType: 'basic',
            basicUsername: 'merchant',
            basicPassword: 'secret',
            body: { orderId: '{{trigger.orderId}}', phone: '{{contact.phone}}' },
            responseMapping: { catalogCount: 'items.length' },
          },
          position: { x: 0, y: 100 },
        },
        {
          id: '3',
          type: 'webhook_dispatch',
          data: {
            label: 'Notify Apps',
            webhookEvent: 'flow.executed',
            targetWebhookIds: ['wh_app_1', 'wh_app_2'],
          },
          position: { x: 0, y: 200 },
        },
      ],
      edges: [
        { id: 'e1-2', source: '1', target: '2' },
        { id: 'e2-3', source: '2', target: '3' },
      ],
    };

    mockFlowModel.findOne.mockResolvedValue(productSyncFlow);
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ items: [{ sku: 'A1' }, { sku: 'B2' }] }),
    });
    global.fetch = fetchMock as any;

    const result = await engine.executeFlowById(mockWorkspaceId, 'flow_prod_1', {
      recipientPhone: '+919999888877',
      triggerPayload: { orderId: 'ORD-777' },
    });

    expect(result.executed).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://shop.example.com/api/orders',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: `Basic ${Buffer.from('merchant:secret').toString('base64')}`,
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ orderId: 'ORD-777', phone: '+919999888877' }),
      }),
    );
    expect(result.variables?.catalogCount).toBe(2);
    expect(mockDispatcher.dispatchEvent).toHaveBeenCalledWith(
      mockWorkspaceId,
      'flow.executed',
      expect.objectContaining({ flowId: 'flow_prod_1' }),
      expect.objectContaining({ targetWebhookIds: ['wh_app_1', 'wh_app_2'] }),
    );
  });

  it('should support plural responseMappings and $. JSONPath prefixes in executeApiCallConfig', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ order: { status: 'delivered', total: 1499 } }),
    });
    global.fetch = fetchMock as any;

    const res = await engine.executeApiCallConfig(
      {
        method: 'GET',
        url: 'https://orders.example.com/api/orders/{{orderId}}',
        responseMappings: {
          orderStatus: '$.order.status',
          orderTotal: 'order.total',
        },
      },
      { orderId: 'ORD-900' },
    );

    expect(res.ok).toBe(true);
    expect(res.mappedVariables).toEqual({
      orderStatus: 'delivered',
      orderTotal: 1499,
    });
  });

  describe('testApiCall & execution traces', () => {
    it('should execute live API test, compute mappedVariables and extractedPaths (up to 40)', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            order: {
              id: 'ORD-551',
              status: 'shipped',
              total: 1499,
              items: [{ sku: 'SKU-1', qty: 2 }],
            },
          }),
      });
      global.fetch = fetchMock as any;

      const res = await engine.testApiCall({
        method: 'GET',
        url: 'https://orders.example.com/api/orders/{{orderId}}',
        authType: 'bearer',
        authToken: 'secret_tok',
        queryParams: { include: 'items' },
        responseMapping: { orderStatus: 'order.status' },
        sampleVariables: { orderId: 'ORD-551' },
      });

      expect(res.ok).toBe(true);
      expect(res.statusCode).toBe(200);
      expect(typeof res.latencyMs).toBe('number');
      expect(res.mappedVariables).toEqual({ orderStatus: 'shipped' });
      expect(res.rawResponse).toEqual(
        expect.objectContaining({ order: expect.objectContaining({ status: 'shipped' }) }),
      );
      expect(res.extractedPaths).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: 'order.status',
            suggestedKey: 'order_status',
            preview: '"shipped"',
            type: 'string',
          }),
          expect.objectContaining({
            path: 'order.items[0].sku',
            suggestedKey: 'order_items_0_sku',
            preview: '"SKU-1"',
            type: 'string',
          }),
        ]),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        'https://orders.example.com/api/orders/ORD-551?include=items',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({ Authorization: 'Bearer secret_tok' }),
        }),
      );
    });

    it('should never throw on external 4xx/5xx, network errors, or SSRF blocks in testApiCall', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: 'Order not found' }),
      }) as any;

      const notFoundRes = await engine.testApiCall({
        method: 'GET',
        url: 'https://orders.example.com/api/orders/MISSING',
      });
      expect(notFoundRes.ok).toBe(false);
      expect(notFoundRes.statusCode).toBe(404);
      expect(notFoundRes.error).toBe('HTTP 404');
      expect(notFoundRes.extractedPaths).toEqual([
        { path: 'error', suggestedKey: 'error', preview: '"Order not found"', type: 'string' },
      ]);

      global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) as any;
      const netErrRes = await engine.testApiCall({
        method: 'GET',
        url: 'https://orders.example.com/api/orders/1',
      });
      expect(netErrRes.ok).toBe(false);
      expect(netErrRes.statusCode).toBeNull();
      expect(netErrRes.error).toBe('ECONNREFUSED');
      expect(netErrRes.extractedPaths).toEqual([]);

      const ssrfRes = await engine.testApiCall({
        method: 'GET',
        url: 'http://127.0.0.1:8080/internal',
      });
      expect(ssrfRes.ok).toBe(false);
      expect(ssrfRes.statusCode).toBeNull();
      expect(ssrfRes.error).toContain('SSRF_BLOCKED');
    });

    it('should cap extractedPaths at 40 entries for large payloads', () => {
      const largeObj: Record<string, number> = {};
      for (let i = 0; i < 60; i++) {
        largeObj[`field_${i}`] = i;
      }
      const paths = engine.extractJsonLeafPaths(largeObj, 40);
      expect(paths).toHaveLength(40);
    });

    it('should return UI-ready execution trace fields and status in executeFlowById and getFlowExecutions', async () => {
      const flowDoc = {
        _id: 'flow_trace_1',
        workspaceId: mockWorkspaceId,
        name: 'Trace Flow',
        active: true,
        nodes: [
          { id: '1', type: 'trigger', data: { label: 'API Trigger', triggerType: 'api_trigger' }, position: { x: 0, y: 0 } },
          {
            id: '2',
            type: 'api_call',
            data: { label: 'Check Inventory', method: 'GET', url: 'https://api.example.com/inv' },
            position: { x: 0, y: 100 },
          },
        ],
        edges: [{ id: 'e1-2', source: '1', target: '2' }],
        recentExecutions: [
          {
            executionId: 'exec_legacy',
            executed: true,
            startedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      };

      mockFlowModel.findOne.mockImplementation(() => ({
        ...flowDoc,
        lean: jest.fn().mockResolvedValue(flowDoc),
      }));

      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: async () => 'Bad Gateway',
      }) as any;

      const simResult = await engine.executeFlowById(mockWorkspaceId, 'flow_trace_1', {
        isSimulation: true,
        variables: { sku: 'SKU-1' },
      });

      expect(simResult.status).toBe('partial');
      expect(simResult.executionId).toMatch(/^exec_/);
      expect(simResult.nodesExecuted).toEqual(['1', '2']);
      expect(simResult.variables).toEqual({ sku: 'SKU-1' });
      expect(simResult.apiResponses?.[0]).toEqual(
        expect.objectContaining({ statusCode: 502, ok: false, latencyMs: expect.any(Number) }),
      );
      expect(simResult.startedAt).toBeDefined();
      expect(simResult.completedAt).toBeDefined();

      const traces = await engine.getFlowExecutions(mockWorkspaceId, 'flow_trace_1');
      const legacy = traces.find((t) => t.executionId === 'exec_legacy');
      expect(legacy).toEqual(
        expect.objectContaining({
          executionId: 'exec_legacy',
          status: 'completed',
          nodesExecuted: [],
          variables: {},
          apiResponses: [],
          webhookDeliveries: [],
          executionLog: [],
        }),
      );
    });

    it('should match regex triggers, send interactive buttons, save activeFlowState, and resume chosen branch', async () => {
      const flowDoc: any = {
        _id: 'flow_it_services',
        workspaceId: mockWorkspaceId,
        name: 'IT Services Interactive Bot',
        active: true,
        nodes: [
          {
            id: 'start_1',
            type: 'trigger',
            position: { x: 40, y: 100 },
            data: {
              label: 'Flow Start',
              triggerType: 'keyword',
              keywords: ['services'],
              regex: '^help\\s+me',
              caseSensitiveRegex: false,
            },
          },
          {
            id: 'msg_welcome',
            type: 'send_message',
            position: { x: 360, y: 100 },
            data: {
              label: 'Welcome Interactive',
              messageText: 'How can we assist you today?',
              buttons: [
                { id: 'btn_choose', title: 'Choose Service' },
                { id: 'btn_team', title: 'Talk to Team' },
              ],
            },
          },
          {
            id: 'msg_list',
            type: 'send_message',
            position: { x: 720, y: 40 },
            data: {
              label: 'Service Menu',
              headerText: 'Our IT Services',
              messageText: 'Select a service to view more details.',
              footerText: 'Powered by NotifyIQ',
              listButtonText: 'Browse Services',
              listSections: [
                {
                  title: 'IT Service Options',
                  rows: [
                    { id: 'list_support', title: 'IT Support', description: 'Technical help' },
                  ],
                },
              ],
            },
          },
          {
            id: 'handoff_1',
            type: 'human_handoff',
            position: { x: 720, y: 260 },
            data: { label: 'Escalate to Team', reason: 'Requested team call' },
          },
        ],
        edges: [
          { id: 'e1', source: 'start_1', sourceHandle: 'start', target: 'msg_welcome' },
          { id: 'e2', source: 'msg_welcome', sourceHandle: 'btn_choose', target: 'msg_list', label: 'Choose Service' },
          { id: 'e3', source: 'msg_welcome', sourceHandle: 'btn_team', target: 'handoff_1', label: 'Talk to Team' },
        ],
      };

      mockFlowModel.find.mockReturnValue({
        sort: jest.fn().mockResolvedValue([flowDoc]),
      });

      const conv: any = {
        _id: 'conv_it_1',
        sentiment: 'neutral',
        activeFlowState: null,
        save: jest.fn().mockResolvedValue(true),
      };
      const contact: any = { _id: 'c_1', phone: '+919999888877', name: 'Aarav' };

      // Turn 1: Inbound regex match -> sends buttons and awaits button tap
      const turn1 = await engine.executeFlowForInboundMessage(
        mockWorkspaceId,
        conv,
        contact,
        'Help me please',
        'neutral',
      );
      expect(turn1.executed).toBe(true);
      expect(turn1.awaitingResponse).toBe(true);
      expect(turn1.awaitingNodeId).toBe('msg_welcome');
      expect(mockMessagesService.sendInteractiveButtonsMessage).toHaveBeenCalledWith(
        mockWorkspaceId,
        expect.objectContaining({
          to: '+919999888877',
          bodyText: 'How can we assist you today?',
          buttons: [
            { id: 'btn_choose', title: 'Choose Service' },
            { id: 'btn_team', title: 'Talk to Team' },
          ],
        }),
      );
      expect(conv.activeFlowState).toEqual(
        expect.objectContaining({
          flowId: 'flow_it_services',
          awaitingNodeId: 'msg_welcome',
        }),
      );

      // Turn 2: User taps "Choose Service" -> resumes at msg_list and sends Interactive List
      const turn2 = await engine.executeFlowForInboundMessage(
        mockWorkspaceId,
        conv,
        contact,
        'Choose Service',
        'neutral',
      );
      expect(turn2.executed).toBe(true);
      expect(turn2.nodesExecuted).toEqual(['msg_list']);
      expect(mockMessagesService.sendInteractiveListMessage).toHaveBeenCalledWith(
        mockWorkspaceId,
        expect.objectContaining({
          to: '+919999888877',
          headerText: 'Our IT Services',
          footerText: 'Powered by NotifyIQ',
        }),
      );
    });
  });
});
