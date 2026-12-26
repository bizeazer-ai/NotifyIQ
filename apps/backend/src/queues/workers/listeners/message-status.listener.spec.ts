jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
  },
}));

import { MessageStatusListener } from './message-status.listener.js';

describe('MessageStatusListener monotonic status ordering', () => {
  it('should not regress status from read back to sent or delivered', async () => {
    const mockMsg = {
      _id: 'msg_1',
      waMessageId: 'wamid.123',
      status: 'read',
      conversationId: 'conv_1',
      save: jest.fn(),
    };

    const mockMessageModel: any = {
      findOne: jest.fn().mockResolvedValue(mockMsg),
      findOneAndUpdate: jest.fn().mockResolvedValue(mockMsg),
    };
    const mockContactModel: any = { findOne: jest.fn().mockResolvedValue(null) };
    const mockSocketGateway: any = { emitToWorkspace: jest.fn() };
    const mockDispatcher: any = { dispatchEvent: jest.fn().mockResolvedValue({}) };

    const listener = new MessageStatusListener(
      mockMessageModel,
      mockContactModel,
      mockSocketGateway,
      mockDispatcher,
    );

    await listener.handle(
      { statuses: [{ id: 'wamid.123', status: 'sent', recipient_id: '919876543210' }] },
      { _id: 'ws_1' } as any,
    );

    expect(mockMessageModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(mockMsg.save).not.toHaveBeenCalled();
    expect(mockSocketGateway.emitToWorkspace).not.toHaveBeenCalled();
  });

  it('should atomically progress status from sent to delivered', async () => {
    const mockMsg = {
      _id: 'msg_2',
      waMessageId: 'wamid.456',
      status: 'sent',
      conversationId: 'conv_2',
      save: jest.fn(),
    };

    const mockMessageModel: any = {
      findOne: jest.fn().mockResolvedValue(mockMsg),
      findOneAndUpdate: jest.fn().mockResolvedValue(mockMsg),
    };
    const mockContactModel: any = { findOne: jest.fn().mockResolvedValue(null) };
    const mockSocketGateway: any = { emitToWorkspace: jest.fn() };
    const mockDispatcher: any = { dispatchEvent: jest.fn().mockResolvedValue({}) };

    const listener = new MessageStatusListener(
      mockMessageModel,
      mockContactModel,
      mockSocketGateway,
      mockDispatcher,
    );

    await listener.handle(
      { statuses: [{ id: 'wamid.456', status: 'delivered', recipient_id: '919876543210' }] },
      { _id: 'ws_1' } as any,
    );

    expect(mockMessageModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'msg_2', status: { $in: ['pending', 'sent'] } },
      { $set: { status: 'delivered' } },
    );
    expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
      'ws_1',
      'message.status_updated',
      expect.objectContaining({ status: 'delivered', previousStatus: 'sent' }),
    );
  });
});
