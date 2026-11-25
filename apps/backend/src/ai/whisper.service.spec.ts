jest.mock('@notifyiq/config', () => ({
  env: {
    OPENAI_API_KEY: 'test-openai-key',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException } from '@nestjs/common';
import { WhisperService } from './whisper.service.js';
import { Message } from '../database/schemas/message.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';

describe('WhisperService', () => {
  let service: WhisperService;

  const mockMessage: any = {
    _id: 'msg_voice_123',
    workspaceId: 'ws_123',
    conversationId: 'conv_123',
    body: '',
    save: jest.fn().mockResolvedValue(true),
  };

  const mockMessageModel: any = {
    findById: jest.fn().mockResolvedValue(mockMessage),
  };

  const mockSocketGateway: any = {
    emitToWorkspace: jest.fn(),
  };

  let originalFetch: any;

  beforeEach(async () => {
    jest.clearAllMocks();
    originalFetch = global.fetch;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhisperService,
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: SocketGateway, useValue: mockSocketGateway },
      ],
    }).compile();

    service = module.get<WhisperService>(WhisperService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.MOCK_SERVICES;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('transcribeAudio', () => {
    it('should throw BadRequestException if audio buffer is empty', async () => {
      const emptyBuffer = Buffer.alloc(0);
      await expect(
        service.transcribeAudio('msg_1', emptyBuffer),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if audio MIME type is unsupported', async () => {
      const audioBuffer = Buffer.from('fake-audio-bytes');
      await expect(
        service.transcribeAudio('msg_1', audioBuffer, 'test.exe', 'application/x-msdownload'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should return mock transcription in mock mode and emit socket event', async () => {
      process.env.MOCK_SERVICES = 'true';
      const audioBuffer = Buffer.from('fake-audio-bytes');

      const transcript = await service.transcribeAudio('msg_voice_123', audioBuffer, 'voice.ogg', 'audio/ogg');

      expect(transcript).toBeDefined();
      expect(typeof transcript).toBe('string');
      expect(mockMessage.save).toHaveBeenCalled();
      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'message.transcript_updated',
        expect.objectContaining({
          messageId: 'msg_voice_123',
          conversationId: 'conv_123',
          transcript,
        }),
      );
    });

    it('should parse OpenAI transcription response in live mode', async () => {
      delete process.env.MOCK_SERVICES;
      const audioBuffer = Buffer.from('fake-ogg-bytes');

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({ text: 'Hello, I need an invoice for last month.' }),
      });

      const transcript = await service.transcribeAudio('msg_voice_123', audioBuffer, 'voice.ogg', 'audio/ogg');

      expect(transcript).toBe('Hello, I need an invoice for last month.');
      expect(mockMessage.body).toBe('Hello, I need an invoice for last month.');
      expect(mockMessage.save).toHaveBeenCalled();
    });

    it('should handle non-speech/silence audio gracefully without hallucinating words', async () => {
      delete process.env.MOCK_SERVICES;
      const audioBuffer = Buffer.from('silent-audio-bytes');

      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({ text: '' }),
      });

      const transcript = await service.transcribeAudio('msg_voice_123', audioBuffer, 'silent.ogg', 'audio/ogg');

      expect(transcript).toBe('[No audible speech detected]');
      expect(mockMessage.body).toBe('[No audible speech detected]');
    });

    it('should not fallback to mock text when live OpenAI request fails (zero silent hallucination)', async () => {
      delete process.env.MOCK_SERVICES;
      const audioBuffer = Buffer.from('failed-audio-bytes');

      global.fetch = jest.fn().mockRejectedValueOnce(new Error('Network timeout'));

      const transcript = await service.transcribeAudio('msg_voice_123', audioBuffer, 'error.ogg', 'audio/ogg');

      expect(transcript).toBe('[Audio transcription unavailable]');
      expect(mockMessage.body).toBe('[Audio transcription unavailable]');
    });
  });
});
