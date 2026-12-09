import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { FlowsController } from './flows.controller.js';
import { FlowsService } from './flows.service.js';
import { FlowExecutionEngine } from './flow-execution.engine.js';
import { CampaignFlowService } from './campaign-flow.service.js';
import { AuthGuard, WorkspaceGuard } from '../common/guards/index.js';
import { TestApiCallDto, TestSimulationDto } from './dto/index.js';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret' },
}));


describe('FlowsController', () => {
  let controller: FlowsController;
  let mockFlowsService: any;
  let mockFlowExecutionEngine: any;

  const mockReq: any = { workspaceId: '507f1f77bcf86cd799439011' };
  const mockFlow = { _id: 'flow_123', name: 'Test Flow', active: true };

  beforeEach(async () => {
    mockFlowsService = {
      createFlow: jest.fn().mockResolvedValue(mockFlow),
      getFlows: jest.fn().mockResolvedValue([mockFlow]),
      getFlowById: jest.fn().mockResolvedValue(mockFlow),
      updateFlow: jest.fn().mockResolvedValue(mockFlow),
      toggleFlowActive: jest.fn().mockResolvedValue({ ...mockFlow, active: true }),
      duplicateFlow: jest.fn().mockResolvedValue({ ...mockFlow, _id: 'flow_456', name: 'Test Flow (Copy)', active: false }),
      deleteFlow: jest.fn().mockResolvedValue({ deleted: true, id: 'flow_123' }),
    };

    mockFlowExecutionEngine = {
      executeFlowForInboundMessage: jest.fn().mockResolvedValue({
        executed: true,
        flowName: 'Test Flow',
        actionsTaken: ['sent_message: Hello'],
      }),
      executeFlowById: jest.fn().mockResolvedValue({
        executionId: 'exec_123',
        executed: true,
        flowId: 'flow_123',
        flowName: 'Test Flow',
        actionsTaken: ['sent_message: Order shipped'],
      }),
      getFlowExecutions: jest.fn().mockResolvedValue([{ executionId: 'exec_123', status: 'completed', executed: true }]),
      getExecutionById: jest.fn().mockResolvedValue({ executionId: 'exec_123', status: 'completed', executed: true }),
      testApiCall: jest.fn().mockResolvedValue({
        ok: true,
        statusCode: 200,
        latencyMs: 42,
        method: 'GET',
        url: 'https://api.example.com/orders/ORD-101',
        rawResponse: { order: { status: 'shipped' } },
        rawBody: '{"order":{"status":"shipped"}}',
        mappedVariables: { orderStatus: 'shipped' },
        extractedPaths: [{ path: 'order.status', suggestedKey: 'order_status', preview: '"shipped"', type: 'string' }],
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FlowsController],
      providers: [
        { provide: FlowsService, useValue: mockFlowsService },
        { provide: FlowExecutionEngine, useValue: mockFlowExecutionEngine },
        { provide: CampaignFlowService, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<FlowsController>(FlowsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('create should call flowsService.createFlow', async () => {
    const res = await controller.create(mockReq, { name: 'New Flow', description: 'Desc' });
    expect(res.data).toEqual(mockFlow);
    expect(mockFlowsService.createFlow).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'New Flow', 'Desc', undefined, undefined);
  });

  it('findAll should return array of flows', async () => {
    const res = await controller.findAll(mockReq);
    expect(res.data).toEqual([mockFlow]);
    expect(mockFlowsService.getFlows).toHaveBeenCalledWith('507f1f77bcf86cd799439011');
  });

  it('findOne should return single flow by ID', async () => {
    const res = await controller.findOne(mockReq, 'flow_123');
    expect(res.data).toEqual(mockFlow);
    expect(mockFlowsService.getFlowById).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123');
  });

  it('update should update flow', async () => {
    const res = await controller.update(mockReq, 'flow_123', { name: 'Updated Name' });
    expect(res.data).toEqual(mockFlow);
    expect(mockFlowsService.updateFlow).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123', { name: 'Updated Name' });
  });

  it('toggleActive should toggle active state', async () => {
    const res = await controller.toggleActive(mockReq, 'flow_123', { active: true });
    expect(res.data.active).toBe(true);
    expect(mockFlowsService.toggleFlowActive).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123', true);
  });

  it('duplicate should clone flow', async () => {
    const res = await controller.duplicate(mockReq, 'flow_123');
    expect(res.data._id).toBe('flow_456');
    expect(mockFlowsService.duplicateFlow).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123');
  });

  it('remove should delete flow', async () => {
    const res = await controller.remove(mockReq, 'flow_123');
    expect(res.data).toEqual({ deleted: true, id: 'flow_123' });
    expect(mockFlowsService.deleteFlow).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123');
  });

  it('testSimulation should run flow simulation via FlowExecutionEngine', async () => {
    const res = await controller.testSimulation(mockReq, { inputMessage: 'What is the price?' });
    expect(res.data.executed).toBe(true);
    expect(mockFlowExecutionEngine.executeFlowForInboundMessage).toHaveBeenCalledWith(
      '507f1f77bcf86cd799439011',
      expect.any(Object),
      expect.any(Object),
      'What is the price?',
      'neutral',
      true,
    );
  });

  it('triggerFlow should execute a specific flow with recipientPhone and external variables', async () => {
    const res = await controller.triggerFlow(mockReq, 'flow_123', {
      recipientPhone: '+919876543210',
      orderId: 'ORD-101',
      variables: { customerTier: 'vip' },
      targetWebhookIds: ['wh_1'],
    });
    expect(res.data.executionId).toBe('exec_123');
    expect(mockFlowExecutionEngine.executeFlowById).toHaveBeenCalledWith(
      '507f1f77bcf86cd799439011',
      'flow_123',
      expect.objectContaining({
        recipientPhone: '+919876543210',
        variables: expect.objectContaining({ orderId: 'ORD-101', customerTier: 'vip' }),
        targetWebhookIds: ['wh_1'],
        triggeredBy: 'api',
      }),
    );
  });

  it('listExecutions and getExecution should inspect execution history', async () => {
    const listRes = await controller.listExecutions(mockReq, 'flow_123');
    expect(listRes.data).toHaveLength(1);
    expect(mockFlowExecutionEngine.getFlowExecutions).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'flow_123');

    const oneRes = await controller.getExecution(mockReq, 'exec_123');
    expect(oneRes.data.executionId).toBe('exec_123');
    expect(mockFlowExecutionEngine.getExecutionById).toHaveBeenCalledWith('507f1f77bcf86cd799439011', 'exec_123');
  });

  it('testApiCall should forward payload to flowExecutionEngine.testApiCall', async () => {
    const payload: TestApiCallDto = {
      method: 'GET',
      url: 'https://api.example.com/orders/{{orderId}}',
      authType: 'bearer',
      authToken: 'tok_123',
      responseMapping: { orderStatus: 'order.status' },
      sampleVariables: { orderId: 'ORD-101' },
    };

    const res = await controller.testApiCall(payload);
    expect(res.data.ok).toBe(true);
    expect(res.data.statusCode).toBe(200);
    expect(res.data.extractedPaths).toHaveLength(1);
    expect(mockFlowExecutionEngine.testApiCall).toHaveBeenCalledWith(payload);
  });

  it('testFlowSimulation (:flowId/test-simulation) should simulate flow with variables', async () => {
    const res = await controller.testFlowSimulation(mockReq, 'flow_123', {
      variables: { orderId: 'ORD-101' },
      recipientPhone: '+919876543210',
    });

    expect(res.data.executionId).toBe('exec_123');
    expect(mockFlowExecutionEngine.executeFlowById).toHaveBeenCalledWith(
      '507f1f77bcf86cd799439011',
      'flow_123',
      expect.objectContaining({
        recipientPhone: '+919876543210',
        variables: { orderId: 'ORD-101' },
        isSimulation: true,
        triggeredBy: 'simulation',
      }),
    );
  });

  it('ValidationPipe whitelist should preserve all TestApiCallDto and TestSimulationDto fields', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });

    const apiDto = await pipe.transform(
      {
        method: 'POST',
        url: 'https://api.example.com/orders',
        authType: 'api_key',
        apiKeyHeader: 'x-api-key',
        apiKeyValue: 'secret',
        basicUsername: 'u',
        basicPassword: 'p',
        headers: { 'X-Custom': '1' },
        queryParams: { expand: 'items' },
        body: { orderId: '{{orderId}}' },
        timeoutMs: 8000,
        responseMapping: { status: 'order.status' },
        sampleVariables: { orderId: 'ORD-1' },
      },
      { type: 'body', metatype: TestApiCallDto },
    );
    expect(apiDto).toMatchObject({
      method: 'POST',
      url: 'https://api.example.com/orders',
      authType: 'api_key',
      apiKeyHeader: 'x-api-key',
      apiKeyValue: 'secret',
      headers: { 'X-Custom': '1' },
      queryParams: { expand: 'items' },
      body: { orderId: '{{orderId}}' },
      timeoutMs: 8000,
      responseMapping: { status: 'order.status' },
      sampleVariables: { orderId: 'ORD-1' },
    });

    const simDto = await pipe.transform(
      {
        variables: { orderId: 'ORD-2' },
        recipientName: 'Aarav',
      },
      { type: 'body', metatype: TestSimulationDto },
    );
    expect(simDto).toMatchObject({
      variables: { orderId: 'ORD-2' },
      recipientName: 'Aarav',
    });
  });
});
