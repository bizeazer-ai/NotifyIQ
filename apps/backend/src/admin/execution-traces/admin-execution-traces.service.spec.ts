import { NotFoundException } from '@nestjs/common';
import { AdminExecutionTracesService } from './admin-execution-traces.service.js';

describe('AdminExecutionTracesService', () => {
  it('should list traces with sorted step summaries and return detailed trace by traceId', async () => {
    const sampleTrace = {
      traceId: 'tr_abc123',
      workspaceId: '507f1f77bcf86cd799439011',
      workspaceName: 'Acme Corp',
      category: 'inbound_message',
      operation: 'meta.webhook.inbound_message',
      title: 'Inbound text from +919876543210',
      status: 'success',
      startedAt: new Date('2026-12-18T04:00:00Z'),
      durationMs: 120,
      stepCount: 2,
      steps: [
        { stepIndex: 1, stepId: 'st_1', stage: 'db_upsert', name: 'Step 2', component: 'InboundMessageListener', status: 'success' },
        { stepIndex: 0, stepId: 'st_0', stage: 'webhook_ingest', name: 'Step 1', component: 'WebhookController', status: 'success' },
      ],
    };

    const mockTraceModel: any = {
      countDocuments: jest.fn().mockResolvedValue(1),
      find: jest.fn().mockReturnValue({
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: jest.fn().mockResolvedValue([sampleTrace]),
            }),
          }),
        }),
      }),
      aggregate: jest.fn().mockResolvedValue([
        { _id: null, total: 1, success: 1, failed: 0, partial: 0, running: 0, avgDurationMs: 120 },
      ]),
      findOne: jest.fn((q: any) => ({
        lean: jest.fn().mockResolvedValue(q.traceId === 'tr_abc123' ? sampleTrace : null),
      })),
    };

    const mockWorkspaceModel: any = {
      find: jest.fn().mockReturnValue({
        sort: () => ({
          limit: () => ({
            lean: jest.fn().mockResolvedValue([{ _id: '507f1f77bcf86cd799439011', name: 'Acme Corp', slug: 'acme' }]),
          }),
        }),
      }),
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({ name: 'Acme Corp', slug: 'acme', plan: 'growth' }),
      }),
    };

    const service = new AdminExecutionTracesService(mockTraceModel, mockWorkspaceModel);

    const list = await service.listTraces({ page: 1, limit: 20, search: '+919876543210' });
    expect(list.items).toHaveLength(1);
    expect(list.items[0].steps[0].stepIndex).toBe(0);
    expect(list.items[0].steps[1].stepIndex).toBe(1);
    expect(list.summary.total).toBe(1);

    const detail = await service.getTraceById('tr_abc123');
    expect(detail.traceId).toBe('tr_abc123');
    expect(detail.steps.map((s: any) => s.stepIndex)).toEqual([0, 1]);

    await expect(service.getTraceById('tr_missing')).rejects.toThrow(NotFoundException);
  });
});
