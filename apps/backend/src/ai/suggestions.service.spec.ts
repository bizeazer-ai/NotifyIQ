jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    GEMINI_API_KEY: 'test-gemini-key',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { NotFoundException } from '@nestjs/common';
import { SuggestionsService } from './suggestions.service.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { Message } from '../database/schemas/message.schema.js';
import { GeminiService } from './gemini.service.js';

describe('SuggestionsService', () => {
  let service: SuggestionsService;

  const mockConversation: any = {
    _id: 'conv_123',
    workspaceId: 'ws_123',
    cachedSuggestions: [],
    save: jest.fn().mockResolvedValue(true),
  };

  const mockConversationModel: any = {
    findOne: jest.fn().mockResolvedValue(mockConversation),
  };

  const mockMessageModel: any = {
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockResolvedValue([
          { body: 'My payment failed and money was deducted', direction: 'inbound' },
        ]),
      }),
    }),
  };

  const mockGeminiService: any = {
    generateJson: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockConversation.cachedSuggestions = [];

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SuggestionsService,
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: GeminiService, useValue: mockGeminiService },
      ],
    }).compile();

    service = module.get<SuggestionsService>(SuggestionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('generateSuggestions', () => {
    it('should throw NotFoundException if conversation does not exist in workspace', async () => {
      mockConversationModel.findOne.mockResolvedValueOnce(null);

      await expect(
        service.generateSuggestions('ws_unknown', 'conv_missing'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should return cached suggestions without calling LLM if forceRefresh is false', async () => {
      mockConversation.cachedSuggestions = ['Cached 1', 'Cached 2', 'Cached 3'];
      mockConversationModel.findOne.mockResolvedValueOnce(mockConversation);

      const result = await service.generateSuggestions('ws_123', 'conv_123', false);

      expect(result).toEqual(['Cached 1', 'Cached 2', 'Cached 3']);
      expect(mockGeminiService.generateJson).not.toHaveBeenCalled();
    });

    it('should bypass cache and invoke Gemini when forceRefresh is true', async () => {
      mockConversation.cachedSuggestions = ['Stale 1', 'Stale 2'];
      mockConversationModel.findOne.mockResolvedValueOnce(mockConversation);

      mockGeminiService.generateJson.mockResolvedValueOnce({
        suggestions: ['Fresh 1', 'Fresh 2', 'Fresh 3'],
      });

      const result = await service.generateSuggestions('ws_123', 'conv_123', true);

      expect(mockGeminiService.generateJson).toHaveBeenCalled();
      expect(result).toEqual(['Fresh 1', 'Fresh 2', 'Fresh 3']);
      expect(mockConversation.save).toHaveBeenCalled();
    });

    it('should return fallback suggestions on payment keywords if Gemini throws an error', async () => {
      mockGeminiService.generateJson.mockRejectedValueOnce(new Error('Quota exceeded'));

      const result = await service.generateSuggestions('ws_123', 'conv_123', false);

      expect(result).toHaveLength(3);
      expect(result[0]).toContain('Apologies for the billing trouble');
      expect(mockConversation.save).toHaveBeenCalled();
    });

    it('should handle empty conversation history with default welcome suggestions', async () => {
      mockMessageModel.find.mockReturnValueOnce({
        sort: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([]),
        }),
      });

      const result = await service.generateSuggestions('ws_123', 'conv_123', true);

      expect(result).toHaveLength(3);
      expect(result[0]).toContain('Hi! How can I help you today?');
    });
  });
});
