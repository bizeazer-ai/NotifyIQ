jest.mock('@notifyiq/config', () => ({
  env: {
    JWT_SECRET: 'test-secret',
    GEMINI_API_KEY: 'test-gemini-key',
    META_API_VERSION: 'v21.0',
    CLIENT_URL: 'http://localhost:5173',
  },
}));

import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { RagService } from './rag.service.js';
import { Knowledge } from '../database/schemas/knowledge.schema.js';
import { Conversation } from '../database/schemas/conversation.schema.js';
import { Contact } from '../database/schemas/contact.schema.js';
import { ExtractedLead } from '../database/schemas/extracted-lead.schema.js';
import { GeminiService } from './gemini.service.js';
import { MessagesService } from '../messages/messages.service.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import { DocumentParserService } from './document-parser.service.js';
import { ChunkingService } from './chunking.service.js';

describe('RagService', () => {
  let service: RagService;

  const mockKnowledgeModel: any = {
    create: jest.fn().mockImplementation((doc) => Promise.resolve({ ...doc, _id: 'k_123' })),
    findOne: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
      exec: jest.fn().mockResolvedValue(null),
    }),
    find: jest.fn().mockReturnValue({
      sort: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
    }),
    aggregate: jest.fn(),
    deleteMany: jest.fn().mockResolvedValue({ deletedCount: 1 }),
  };

  const mockConversationModel: any = {
    findById: jest.fn().mockResolvedValue(null),
    findByIdAndUpdate: jest.fn().mockResolvedValue(true),
  };

  const mockContactModel: any = {
    findById: jest.fn().mockResolvedValue(null),
  };

  const mockExtractedLeadModel: any = {
    findOne: jest.fn().mockResolvedValue(null),
  };

  const mockGeminiService: any = {
    generateEmbedding: jest.fn().mockResolvedValue([0.1, 0.2, 0.3]),
    generateCompletion: jest.fn().mockResolvedValue('Verified answer from knowledge context'),
  };

  const mockMessageService: any = {
    getMessageHistory: jest.fn().mockResolvedValue([]),
  };

  const mockWorkspaceService: any = {
    getAutoReplySettings: jest.fn().mockResolvedValue({}),
  };

  const mockDocumentParserService: any = {
    parseDocument: jest.fn().mockResolvedValue('Document raw text content'),
  };

  const mockChunkingService: any = {
    splitText: jest.fn().mockReturnValue([
      { chunkIndex: 0, content: 'Chunk 0 content', contentHash: 'hash_0' },
      { chunkIndex: 1, content: 'Chunk 1 content', contentHash: 'hash_1' },
    ]),
    hashContent: jest.fn().mockReturnValue('hash_doc_123'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RagService,
        { provide: getModelToken(Knowledge.name), useValue: mockKnowledgeModel },
        { provide: getModelToken(Conversation.name), useValue: mockConversationModel },
        { provide: getModelToken(Contact.name), useValue: mockContactModel },
        { provide: getModelToken(ExtractedLead.name), useValue: mockExtractedLeadModel },
        { provide: GeminiService, useValue: mockGeminiService },
        { provide: MessagesService, useValue: mockMessageService },
        { provide: WorkspacesService, useValue: mockWorkspaceService },
        { provide: DocumentParserService, useValue: mockDocumentParserService },
        { provide: ChunkingService, useValue: mockChunkingService },
      ],
    }).compile();

    service = module.get<RagService>(RagService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Ticket B1: Zero-Hallucination Fallback & RAG Overhaul', () => {
    it('should escalate to human agent and return transparent fallback when no documents match threshold', async () => {
      mockKnowledgeModel.aggregate.mockResolvedValue([]); // Vector search returns empty
      mockKnowledgeModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]), // No documents in fallback
          }),
        }),
      });

      const result = await service.queryKnowledgeBase('ws_123', 'What is your wholesale pricing?', 'conv_456');

      expect(mockConversationModel.findByIdAndUpdate).toHaveBeenCalledWith('conv_456', {
        isHumanTakeover: true,
        needsHumanIntervention: true,
        status: 'open',
      });
      expect(result.confidenceScore).toBe(0.0);
      expect(result.sources).toEqual([]);
      expect(result.answer).toContain('routed your inquiry to our support team');
      // Must NOT contain hallucinated mock pricing
      expect(result.answer).not.toContain('$0.002');
      expect(result.answer).not.toContain('wholesale messaging');
    });

    it('should use cosine similarity search when vector search returns 0 results and answer with Gemini', async () => {
      mockKnowledgeModel.aggregate.mockResolvedValue([]); // Vector search returns 0
      const queryVec = [0.1, 0.2, 0.3];
      mockGeminiService.generateEmbedding.mockResolvedValue(queryVec);

      mockKnowledgeModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                docId: 'doc_1',
                title: 'Refund Policy.pdf',
                fileType: 'pdf',
                chunkIndex: 0,
                content: 'Full refunds are provided within 14 days of purchase.',
                embedding: [0.1, 0.2, 0.3], // Exact match: similarity = 1.0 >= 0.60
              },
            ]),
          }),
        }),
      });

      mockGeminiService.generateCompletion.mockResolvedValue('Refunds are issued within 14 days.');

      const result = await service.queryKnowledgeBase('ws_123', 'How can I get a refund?');

      expect(result.confidenceScore).toBeGreaterThanOrEqual(0.60);
      expect(result.sources).toContain('Refund Policy.pdf');
      expect(result.answer).toBe('Refunds are issued within 14 days.');
    });

    it('should escalate conversation when Gemini completion encounters an error', async () => {
      mockKnowledgeModel.aggregate.mockResolvedValue([
        {
          docId: 'doc_1',
          title: 'Pricing.pdf',
          chunkIndex: 0,
          content: 'Pricing plans',
        },
      ]);
      mockGeminiService.generateCompletion.mockRejectedValue(new Error('Gemini API quota exceeded'));

      const result = await service.queryKnowledgeBase('ws_123', 'Pricing query', 'conv_789');

      expect(mockConversationModel.findByIdAndUpdate).toHaveBeenCalledWith('conv_789', {
        isHumanTakeover: true,
        needsHumanIntervention: true,
        status: 'open',
      });
      expect(result.confidenceScore).toBe(0.0);
      expect(result.answer).toContain('escalated this conversation to our support team');
    });
  });

  describe('Document Ingestion', () => {
    it('should parse, chunk, vectorize and index document chunks', async () => {
      mockKnowledgeModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(null),
        }),
        exec: jest.fn().mockResolvedValue(null),
      });

      const buffer = Buffer.from('PDF File binary content');
      const res = await service.ingestDocument('ws_123', buffer, 'UserManual.pdf', 'pdf');

      expect(res.totalChunks).toBe(2);
      expect(res.title).toBe('UserManual.pdf');
      expect(mockDocumentParserService.parseDocument).toHaveBeenCalled();
      expect(mockChunkingService.splitText).toHaveBeenCalled();
      expect(mockGeminiService.generateEmbedding).toHaveBeenCalledTimes(2);
      expect(mockKnowledgeModel.create).toHaveBeenCalledTimes(2);
    });

    it('should skip duplicate chunk hashes during document ingestion', async () => {
      // Mock first chunk exists, second chunk is new
      mockKnowledgeModel.findOne
        .mockReturnValueOnce({
          select: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue({ _id: 'existing_chunk_0' }),
          }),
        })
        .mockReturnValueOnce({
          select: jest.fn().mockReturnValue({
            lean: jest.fn().mockResolvedValue(null),
          }),
        });

      const buffer = Buffer.from('PDF File binary content');
      const res = await service.ingestDocument('ws_123', buffer, 'DuplicateCheck.pdf', 'pdf');

      expect(res.totalChunks).toBe(1); // Only 1 new chunk ingested
      expect(mockKnowledgeModel.create).toHaveBeenCalledTimes(1);
    });

    it('should return existing document without re-embedding if raw content hash already exists in uploadKnowledgeDoc', async () => {
      const existingDoc = { _id: 'k_existing', contentHash: 'hash_doc_123' };
      mockKnowledgeModel.findOne.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(existingDoc),
      });

      const res = await service.uploadKnowledgeDoc('ws_123', 'Test Doc', 'Identical content body');

      expect(res).toBe(existingDoc);
      expect(mockGeminiService.generateEmbedding).not.toHaveBeenCalled();
      expect(mockKnowledgeModel.create).not.toHaveBeenCalled();
    });
  });
});
