jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    GEMINI_API_KEY: 'test-gemini-key',
    CLIENT_URL: 'http://localhost:5173',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { SentimentService } from './sentiment.service.js';
import { Message } from '../database/schemas/message.schema.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { GeminiService } from './gemini.service.js';

describe('SentimentService', () => {
  let service: SentimentService;

  const mockMessageModel: any = {
    findById: jest.fn(),
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
    }),
  };

  const mockConversation: any = {
    _id: 'conv_123',
    workspaceId: 'ws_123',
    sentiment: 'neutral',
    summary: 'Previous conversation summary',
    cachedSuggestions: [],
    needsHumanIntervention: false,
    save: jest.fn().mockResolvedValue(true),
  };

  const mockConversationModel: any = {
    findById: jest.fn().mockResolvedValue(mockConversation),
  };

  const mockSocketGateway: any = {
    emitToWorkspace: jest.fn(),
  };

  const mockGeminiService: any = {
    generateJson: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockConversation.sentiment = 'neutral';
    mockConversation.summary = 'Previous summary';
    mockConversation.cachedSuggestions = [];
    mockConversation.needsHumanIntervention = false;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SentimentService,
        { provide: getModelToken(Message.name), useValue: mockMessageModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: SocketGateway, useValue: mockSocketGateway },
        { provide: GeminiService, useValue: mockGeminiService },
      ],
    }).compile();

    service = module.get<SentimentService>(SentimentService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Ticket B2: AI Token Consolidation & Unified Inbound Analysis', () => {
    it('should consolidate userSummary, sentiment, and 3 suggested replies in a single LLM call', async () => {
      mockGeminiService.generateJson.mockResolvedValue({
        userSummary: 'Customer inquiring about enterprise SLA and dedicated server options.',
        sentiment: 'positive',
        suggestions: [
          'Yes, we provide 99.9% uptime SLA on our Enterprise plan.',
          'Would you like to schedule a quick call with our enterprise architect?',
          'Here is our enterprise compliance and security whitepaper.',
        ],
      });

      const sentiment = await service.analyzeConversationSentiment(
        'ws_123',
        'conv_123',
        'Can you share details on your enterprise SLA?',
      );

      expect(sentiment).toBe('positive');
      expect(mockGeminiService.generateJson).toHaveBeenCalledTimes(1);
      expect(mockConversation.sentiment).toBe('positive');
      expect(mockConversation.summary).toBe('Customer inquiring about enterprise SLA and dedicated server options.');
      expect(mockConversation.cachedSuggestions).toHaveLength(3);
      expect(mockConversation.cachedSuggestions[0]).toContain('99.9% uptime SLA');
      expect(mockConversation.save).toHaveBeenCalled();
    });

    it('should escalate to human agent when sentiment is urgent or negative', async () => {
      mockGeminiService.generateJson.mockResolvedValue({
        userSummary: 'Customer experiencing payment failure during card tokenization.',
        sentiment: 'urgent',
        suggestions: [
          'Apologies for the billing trouble. I am checking our payment logs now.',
          'Could you please share the payment transaction ID?',
          'Let me initiate a manual verification right away.',
        ],
      });

      const sentiment = await service.analyzeConversationSentiment(
        'ws_123',
        'conv_123',
        'Payment failed on checkout and money was deducted from my account! Fix this now!',
      );

      expect(sentiment).toBe('urgent');
      expect(mockConversation.needsHumanIntervention).toBe(true);
      expect(mockSocketGateway.emitToWorkspace).toHaveBeenCalledWith(
        'ws_123',
        'escalation.alert',
        expect.objectContaining({
          conversationId: 'conv_123',
          sentiment: 'urgent',
        }),
      );
    });
  });
});
