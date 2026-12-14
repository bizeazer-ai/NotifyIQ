import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { WhatsappFlowsController } from './whatsapp-flows.controller.js';
import { WhatsappFlowsService } from './whatsapp-flows.service.js';
import { AuthGuard, WorkspaceGuard, API_KEY_SCOPES_KEY } from '../common/guards/index.js';
import {
  SendWhatsappFlowDto,
  SendBatchWhatsappFlowDto,
  UpdateWhatsappFlowConfigDto,
  TestFlowOperationDto,
} from './dto/index.js';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret', META_APP_SECRET: 'meta-secret' },
}));

describe('WhatsappFlowsController', () => {
  let controller: WhatsappFlowsController;
  let mockService: any;
  const reflector = new Reflector();

  const mockReq: any = {
    workspaceId: 'ws_123',
    user: { userId: 'usr_1', workspaceId: 'ws_123', role: 'admin', email: 'a@b.com' },
  };

  beforeEach(async () => {
    mockService = {
      createFlow: jest.fn().mockResolvedValue({ _id: 'wf_1', name: 'Order Form' }),
      listFlows: jest.fn().mockResolvedValue([{ _id: 'wf_1', name: 'Order Form' }]),
      syncFromMeta: jest.fn().mockResolvedValue([{ _id: 'wf_1' }]),
      getEncryptionStatus: jest.fn().mockResolvedValue({ configured: true }),
      setupDynamicEncryption: jest.fn().mockResolvedValue({ publicKey: 'PEM', endpointUrl: 'https://...' }),
      listSubmissions: jest.fn().mockResolvedValue([{ _id: 'sub_1' }]),
      listDispatches: jest.fn().mockResolvedValue([{ _id: 'disp_1', flowToken: 'niq_1' }]),
      testOperation: jest.fn().mockResolvedValue({
        ok: true,
        statusCode: 200,
        latencyMs: 35,
        method: 'GET',
        url: 'https://api.shop.example.com/orders/ORD-1',
        rawResponse: { order: { status: 'shipped' } },
        rawBody: '{"order":{"status":"shipped"}}',
        mappedScreenData: { order_status: 'shipped' },
        extractedPaths: [{ path: 'order.status', suggestedKey: 'order_status', preview: '"shipped"', type: 'string' }],
      }),
      getFlowById: jest.fn().mockResolvedValue({ _id: 'wf_1' }),
      updateFlowConfig: jest.fn().mockResolvedValue({ _id: 'wf_1', followUpConfig: { targetWebhookIds: ['wh_1'] } }),
      uploadFlowAssets: jest.fn().mockResolvedValue({ _id: 'wf_1' }),
      publishFlow: jest.fn().mockResolvedValue({ _id: 'wf_1', status: 'PUBLISHED' }),
      cloneFlow: jest.fn().mockResolvedValue({ _id: 'wf_2', status: 'DRAFT' }),
      dispatchFlow: jest.fn().mockResolvedValue({ dispatch: { _id: 'disp_1', flowToken: 'niq_1' }, message: {} }),
      dispatchFlowBatch: jest.fn().mockResolvedValue({ batchId: 'batch_1', total: 2, sentCount: 2, failedCount: 0, results: [] }),
      deleteOrDeprecateFlow: jest.fn().mockResolvedValue({ success: true, action: 'deleted' }),
      handleDynamicDataExchange: jest.fn().mockResolvedValue('ENCRYPTED_BASE64'),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [WhatsappFlowsController],
      providers: [{ provide: WhatsappFlowsService, useValue: mockService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(WorkspaceGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<WhatsappFlowsController>(WhatsappFlowsController);
  });

  it('should enforce @RequireScopes on every authenticated route and keep dataExchange public', () => {
    const proto = WhatsappFlowsController.prototype;
    const expectScopes = (methodName: keyof WhatsappFlowsController, expected: string[] | undefined) => {
      const scopes = reflector.get<string[]>(API_KEY_SCOPES_KEY, proto[methodName]);
      expect(scopes).toEqual(expected);
    };

    expectScopes('createFlow', ['flows']);
    expectScopes('listFlows', ['flows', 'read']);
    expectScopes('syncFromMeta', ['flows']);
    expectScopes('getEncryptionStatus', ['flows', 'read']);
    expectScopes('setupEncryption', ['flows']);
    expectScopes('listAllSubmissions', ['flows', 'read']);
    expectScopes('listAllDispatches', ['flows', 'read']);
    expectScopes('testOperation', ['flows', 'send']);
    expectScopes('getFlow', ['flows', 'read']);
    expectScopes('updateConfig', ['flows']);
    expectScopes('uploadAssets', ['flows']);
    expectScopes('publishFlow', ['flows']);
    expectScopes('cloneFlow', ['flows']);
    expectScopes('sendFlow', ['flows', 'send']);
    expectScopes('sendFlowBatch', ['flows', 'send']);
    expectScopes('triggerFlow', ['flows', 'send']);
    expectScopes('testFlowOperation', ['flows', 'send']);
    expectScopes('getFlowSubmissions', ['flows', 'read']);
    expectScopes('getFlowDispatches', ['flows', 'read']);
    expectScopes('deleteFlow', ['flows']);
    expectScopes('dataExchange', undefined);
  });

  it('should delegate updateConfig, sendFlowBatch, triggerFlow, testOperation, and listDispatches', async () => {
    const cfgRes = await controller.updateConfig(mockReq, 'wf_1', {
      followUpConfig: { targetWebhookIds: ['wh_1'] },
    });
    expect(cfgRes.data.followUpConfig.targetWebhookIds).toEqual(['wh_1']);
    expect(mockService.updateFlowConfig).toHaveBeenCalledWith(
      'ws_123',
      'wf_1',
      { followUpConfig: { targetWebhookIds: ['wh_1'] } },
      'usr_1',
    );

    const batchRes = await controller.sendFlowBatch(mockReq, 'wf_1', {
      recipients: [{ phone: '+919876543210', initialData: { order_id: 'ORD-1' } }],
    });
    expect(batchRes.data.batchId).toBe('batch_1');

    const trigRes = await controller.triggerFlow(mockReq, 'wf_1', {
      to: '+919876543210',
      externalContext: { source: 'shopify' },
    });
    expect(trigRes.data.dispatch.flowToken).toBe('niq_1');

    const testRes = await controller.testOperation(mockReq, {
      url: 'https://api.shop.example.com/orders/ORD-1',
      authType: 'bearer',
      authToken: 'tok',
    });
    expect(testRes.data.ok).toBe(true);
    expect(testRes.data.extractedPaths).toHaveLength(1);

    const dispRes = await controller.listAllDispatches(mockReq, 'wf_1', 'camp_1');
    expect(dispRes.data).toHaveLength(1);
    expect(mockService.listDispatches).toHaveBeenCalledWith('ws_123', 'wf_1', 'camp_1');
  });

  it('ValidationPipe whitelist should preserve all DTO fields for Send, SendBatch, UpdateConfig, and TestOperation', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });

    const sendDto = await pipe.transform(
      {
        to: '+919876543210',
        dispatchType: 'interactive',
        initialData: { order_id: 'ORD-1' },
        externalContext: { tenant: 'acme' },
        targetWebhookIds: ['wh_1'],
        externalWebhookUrls: ['https://crm.example.com/hook'],
        webhookTargets: [{ id: 'wh_1', name: 'CRM', url: 'https://crm.example.com/hook', events: ['whatsapp_flow.submitted'] }],
      },
      { type: 'body', metatype: SendWhatsappFlowDto },
    );
    expect(sendDto.externalContext).toEqual({ tenant: 'acme' });
    expect(sendDto.webhookTargets).toHaveLength(1);

    const batchDto = await pipe.transform(
      {
        recipients: [{ phone: '+919876543210', name: 'Aarav', initialData: { order_id: 'ORD-1' } }],
        externalContext: { campaignSource: 'erp' },
        targetWebhookIds: ['wh_1'],
        webhookTargets: [{ name: 'ERP', url: 'https://erp.example.com/hook' }],
      },
      { type: 'body', metatype: SendBatchWhatsappFlowDto },
    );
    expect(batchDto.recipients).toHaveLength(1);
    expect(batchDto.recipients[0].initialData).toEqual({ order_id: 'ORD-1' });

    const cfgDto = await pipe.transform(
      {
        isDynamic: true,
        dynamicConfig: {
          authConfig: { authType: 'login_token', loginUrl: 'https://api.example.com/login' },
          operations: { INIT: { url: 'https://api.example.com/products', method: 'GET' } },
        },
        followUpConfig: {
          targetWebhookIds: ['wh_1'],
          webhookTargets: [{ name: 'Slack', url: 'https://slack.example.com/hook' }],
        },
      },
      { type: 'body', metatype: UpdateWhatsappFlowConfigDto },
    );
    expect(cfgDto.dynamicConfig?.operations?.INIT?.url).toBe('https://api.example.com/products');
    expect(cfgDto.followUpConfig?.targetWebhookIds).toEqual(['wh_1']);

    const opDto = await pipe.transform(
      {
        screen: 'ORDER_LOOKUP',
        method: 'GET',
        url: 'https://api.example.com/orders/{{data.order_id}}',
        authType: 'login_token',
        loginUrl: 'https://api.example.com/login',
        loginMethod: 'POST',
        loginBody: { user: 'demo' },
        loginTokenPath: 'data.token',
        loginHeaderName: 'Authorization',
        loginTokenPrefix: 'Bearer',
        responseMapping: { status: 'order.status' },
        sampleData: { order_id: 'ORD-1' },
        sampleContext: { storeId: 's1' },
      },
      { type: 'body', metatype: TestFlowOperationDto },
    );
    expect(opDto.loginUrl).toBe('https://api.example.com/login');
    expect(opDto.sampleData).toEqual({ order_id: 'ORD-1' });
  });
});
