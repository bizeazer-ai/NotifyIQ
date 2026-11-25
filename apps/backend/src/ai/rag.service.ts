import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import crypto from 'crypto';
import { GeminiService } from './gemini.service.js';
import { DocumentParserService } from './document-parser.service.js';
import { ChunkingService } from './chunking.service.js';
import { Knowledge, KnowledgeDocument } from '../database/schemas/knowledge.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { ExtractedLead, ExtractedLeadDocument } from '../database/schemas/extracted-lead.schema.js';
import { WorkspacesService } from '../workspaces/workspaces.service.js';
import { MessagesService } from '../messages/messages.service.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  constructor(
    @InjectModel(Knowledge.name) private readonly knowledgeModel: Model<KnowledgeDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    private readonly geminiService: GeminiService,
    private readonly messageService: MessagesService,
    private readonly workspaceService: WorkspacesService,
    private readonly documentParserService: DocumentParserService,
    private readonly chunkingService: ChunkingService,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() @InjectModel(Contact.name) private readonly contactModel?: Model<ContactDocument>,
    @Optional() @InjectModel(ExtractedLead.name) private readonly extractedLeadModel?: Model<ExtractedLeadDocument>,
  ) { }


  /**
   * Parses, chunks, vectorizes, and indexes multi-format documents (.pdf, .docx, .yaml, .json, .csv, .txt)
   */
  async ingestDocument(
    workspaceId: string,
    fileBuffer: Buffer,
    fileName: string,
    fileType: string,
  ): Promise<{ docId: string; totalChunks: number; title: string }> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }

    const docId = `doc_${crypto.randomBytes(8).toString('hex')}`;
    const ext = (fileType || fileName.split('.').pop() || 'txt').toLowerCase();

    this.logger.log(`[RagService] Ingesting multi-format document "${fileName}" (Type: ${ext}) for workspace: ${workspaceId}`);

    // 1. Extract raw text from file buffer
    const fullText = await this.documentParserService.parseDocument(fileBuffer, fileName, ext);

    // 2. Chunk document text into overlapping 500-token blocks
    const chunks = this.chunkingService.splitText(fullText, 500, 50);

    this.logger.log(`[RagService] Document split into ${chunks.length} chunks. Generating Gemini 768-dim embeddings...`);

    // 3. Generate embeddings and store unique chunks (prevent duplicate chunk ingestion)
    let ingestedCount = 0;
    for (const chunk of chunks) {
      const existing = await this.knowledgeModel.findOne({
        workspaceId,
        contentHash: chunk.contentHash,
      }).select('_id').lean();

      if (existing) {
        this.logger.debug(`[RagService] Skipping duplicate chunk hash ${chunk.contentHash} for "${fileName}"`);
        continue;
      }

      const embedding = await this.geminiService.generateEmbedding(chunk.content, { workspaceId, feature: 'embedding' });

      await this.knowledgeModel.create({
        workspaceId,
        docId,
        title: fileName,
        fileType: ext,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        contentHash: chunk.contentHash,
        embedding,
      });
      ingestedCount++;
    }

    return {
      docId,
      totalChunks: ingestedCount,
      title: fileName,
    };
  }

  /**
   * Uploads raw text string as a document
   */
  async uploadKnowledgeDoc(workspaceId: string, title: string, content: string): Promise<Knowledge> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }

    const contentHash = this.chunkingService.hashContent(content);
    const existing = await this.knowledgeModel.findOne({
      workspaceId,
      contentHash,
    }).exec();
    if (existing) {
      this.logger.log(`[RagService] Document with identical content already exists (id: ${existing._id}). Returning existing.`);
      return existing;
    }

    const docId = `doc_${crypto.randomBytes(8).toString('hex')}`;
    const embedding = await this.geminiService.generateEmbedding(content, { workspaceId, feature: 'embedding' });

    return this.knowledgeModel.create({
      workspaceId,
      docId,
      title,
      fileType: 'txt',
      chunkIndex: 0,
      content,
      contentHash,
      embedding,
    });
  }

  /**
   * Retrieves the entire knowledge base for a workspace
   */
  async getKnowledgeBase(workspaceId: string): Promise<KnowledgeDocument[]> {
    this.logger.log(`[RagService] Fetching knowledge base for workspace: ${workspaceId}`);

    return this.knowledgeModel
      .find({ workspaceId })
      .sort({ docId: 1, chunkIndex: 1 })
      .select(" -embedding")
      .exec();
  }

  /**
   * Deletes a knowledge document by ID or docId
   */
  async deleteKnowledgeDoc(workspaceId: string, id: string): Promise<boolean> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }
    this.logger.log(`[RagService] Deleting knowledge document: ${id} in workspace: ${workspaceId}`);
    let filter: any = { workspaceId };
    if (Types.ObjectId.isValid(id)) {
      filter.$or = [{ _id: id }, { docId: id }];
    } else {
      filter.docId = id;
    }
    const res = await this.knowledgeModel.deleteMany(filter);
    return (res.deletedCount || 0) > 0;
  }

  /**
   * Queries knowledge base via MongoDB Atlas Vector Search with Cosine Similarity Fallback Engine
   */
  async queryKnowledgeBase(
    workspaceId: string,
    query: string,
    conversationId?: string,
  ): Promise<{ answer: string; sources: string[]; confidenceScore: number, userDetails?:Record<string,string>}> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }
    this.logger.log(`[RagService] Querying knowledge base for: "${query}" in workspace: ${workspaceId}`);
    const autoReplySettings = await this.workspaceService.getAutoReplySettings(workspaceId);

    // Fetch customer profile, user summary & recent chat history context if conversationId is provided
    let historyContextText = '';
    if (conversationId) {
      try {
        const conversation = await this.conversationModel.findById(conversationId);
        const userSummary = conversation?.summary;
        const recentMsgs = await this.messageService.getMessageHistory(workspaceId, conversationId);
        const last10 = recentMsgs.slice(-10);

        let userProfileBlock = '';
        if (conversation?.contactId && this.contactModel) {
          const contact = await this.contactModel.findById(conversation.contactId);
          if (contact) {
            const lead = this.extractedLeadModel
              ? await this.extractedLeadModel.findOne({ workspaceId, contactPhone: contact.phone })
              : null;

            userProfileBlock = [
              'Customer Profile & Known Details:',
              `- Name: ${contact.name || lead?.name || 'Customer'}`,
              `- Phone: ${contact.phone}`,
              contact.tags?.length ? `- Tags/Segment: ${contact.tags.join(', ')}` : null,
              lead?.category ? `- Inquiry Category: ${lead.category}` : null,
              lead?.productInterest ? `- Product Interest: ${lead.productInterest}` : null,
              lead?.budget ? `- Budget/Quantity: ${lead.budget}` : null,
            ]
              .filter(Boolean)
              .join('\n');
          }
        }

        const summaryBlock = userSummary
          ? `User Summary & Historical Context:\n"${userSummary}"`
          : '';
        const historyBlock = last10.length > 0
          ? 'Recent Conversation History (Last 10 Messages):\n' +
            last10.map((m) => `${m.direction === 'inbound' ? 'Customer' : 'Assistant'}: ${m.body}`).join('\n')
          : '';

        historyContextText = [userProfileBlock, summaryBlock, historyBlock].filter(Boolean).join('\n\n').trim();
      } catch (err: any) {
        this.logger.warn(`[RagService] Could not fetch chat history/summary for conversation ${conversationId}: ${err.message}`);
      }
    }


    const queryEmbedding = await this.geminiService.generateEmbedding(query, { workspaceId, feature: 'rag' });
    let contextDocs: Knowledge[] = [];
    let topConfidenceScore = 0.85;

    // 1. Attempt Atlas Vector Search
    try {
      contextDocs = await this.knowledgeModel.aggregate([
        {
          $vectorSearch: {
            index: 'vector_index',
            path: 'embedding',
            queryVector: queryEmbedding,
            numCandidates: 20,
            limit: 4,
            filter: { workspaceId },
          },
        },
      ]);
    } catch (err: any) {
      this.logger.warn(`[RagService] Atlas Vector Search failed, using Cosine Similarity Fallback Engine: ${err.message}`);
    }

    // 2. Fallback to exact Mathematical Cosine Similarity Search if Atlas Vector index returns 0
    if (!contextDocs || contextDocs.length === 0) {
      const fallbackResult = await this.cosineSimilaritySearch(workspaceId, queryEmbedding);
      contextDocs = fallbackResult.docs;
      topConfidenceScore = fallbackResult.topScore;
    }

    if (contextDocs.length === 0) {
      this.logger.warn(`[RagService] No relevant knowledge documents passed similarity threshold for query: "${query}"`);
      if (conversationId) {
        await this.conversationModel.findByIdAndUpdate(conversationId, {
          isHumanTakeover: true,
          needsHumanIntervention: true,
          status: 'open',
        }).catch((err: any) => this.logger.warn(`[RagService] Could not escalate conversation ${conversationId}: ${err.message}`));
      }
      return {
        answer: "I apologize, but I do not have verified information in our knowledge base to answer your question accurately. I have routed your inquiry to our support team, and an agent will follow up with you shortly.",
        sources: [],
        confidenceScore: 0.0,
      };
    }

    // Business operating hours awareness
    let businessTimeContext = '';
    const operatingHours = autoReplySettings?.operatingHours;
    if (operatingHours && operatingHours.enabled) {
      try {
        const tz = operatingHours.timezone || 'Asia/Kolkata';
        const nowInTz = new Date(new Date().toLocaleString('en-US', { timeZone: tz }));
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const dayStr = dayNames[nowInTz.getDay()];
        const timeStr = nowInTz.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

        const currentDay = nowInTz.getDay();
        const currentHour = nowInTz.getHours();
        const currentMinute = nowInTz.getMinutes();
        const currentTimeMinutes = currentHour * 60 + currentMinute;
        const [startH, startM] = (operatingHours.startTime || '09:00').split(':').map(Number);
        const [endH, endM] = (operatingHours.endTime || '18:00').split(':').map(Number);
        const isWorkDay = Array.isArray(operatingHours.workDays) ? operatingHours.workDays.includes(currentDay) : true;
        const isWithinHours = isWorkDay && currentTimeMinutes >= ((startH || 9) * 60 + (startM || 0)) && currentTimeMinutes < ((endH || 18) * 60 + (endM || 0));

        businessTimeContext = `Current Business Time: ${dayStr} ${timeStr} (${tz})\nBusiness Operating Status: ${isWithinHours ? 'OPEN' : 'CLOSED'} (Operating Hours: ${operatingHours.startTime} - ${operatingHours.endTime})`;
      } catch (_) {}
    }

    const contextText = contextDocs.map((doc, idx) => `[Source ${idx + 1} - ${doc.title} (Chunk ${doc.chunkIndex})]:\n${doc.content}`).join('\n\n');
    const sources = Array.from(new Set(contextDocs.map((doc) => doc.title)));

    let answer = '';
    let userDetails: { name?: string; category?: string; budget?: string; productInterest?: string } | undefined = undefined;

    try {
      const systemInstruction = `You are a personalized, helpful AI support assistant. You must answer the user question strictly using the provided knowledge context, customer profile, and conversation history.
${businessTimeContext ? '\n' + businessTimeContext + '\n' : ''}
CRITICAL INSTRUCTIONS FOR PERSONALIZATION & GROUNDING:
- STRICT CONTEXT GROUNDING: You must answer the user's inquiry SOLELY and EXCLUSIVELY based on the provided Knowledge Base Context. If the context does not contain verified answers or pricing, you MUST NOT speculate, assume, invent pricing, or hallucinate facts. Explicitly and politely state that you do not have that verified information and route the inquiry to a human support agent.
- If customer profile details or conversation summary are provided above, ALWAYS personalize your response to the customer (e.g. address them warmly by name, seamlessly acknowledge their previous requests or topics without asking them to repeat themselves).
- Do NOT make up facts, mock plans, or external knowledge. Always remain professional, polite, and concise.

If you can detect any customer details (name, lead category, budget, or specific product of interest) from the conversation, format your final response as valid JSON with:
{
  "reply": "Your personalized conversational reply to the customer",
  "userDetails": {
    "name": "Customer name if mentioned",
    "category": "Inquiry category (e.g. Wholesale, Pricing, General)",
    "budget": "Budget or quantity if mentioned",
    "productInterest": "Products or services asked about"
  }
}
If no lead details are detected, return a normal concise reply.`;

      const prompt = `${historyContextText ? historyContextText + '\n\n' : ''}Knowledge Base Context:\n${contextText}\n\nUser Question / Latest Message:\n${query}`;
      answer = await this.geminiService.generateCompletion(prompt, systemInstruction, { workspaceId, feature: 'reply' });

      // Parse structured JSON if returned
      try {
        const trimmed = answer.trim().replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          const parsed = JSON.parse(trimmed);
          if (parsed.reply) {
            answer = parsed.reply;
          }
          if (parsed.userDetails && Object.values(parsed.userDetails).some((v) => !!v)) {
            userDetails = parsed.userDetails;
          }
        }
      } catch (_) {}
    } catch (err: any) {
      this.logger.error(`[RagService] Gemini completion failed: ${err.message}`);
      if (conversationId) {
        await this.conversationModel.findByIdAndUpdate(conversationId, {
          isHumanTakeover: true,
          needsHumanIntervention: true,
          status: 'open',
        }).catch((e: any) => this.logger.warn(`[RagService] Could not escalate conversation ${conversationId}: ${e.message}`));
      }
      return {
        answer: "I apologize, but I am unable to process your request with verified accuracy right now. I have escalated this conversation to our support team for personal assistance.",
        sources: [],
        confidenceScore: 0.0,
        userDetails,
      };
    }

    return {
      answer,
      sources,
      confidenceScore: topConfidenceScore,
      userDetails,
    };
  }


  /**
   * Exact Mathematical Cosine Similarity Search Engine (Dot Product / Magnitude)
   * Evaluates all knowledge chunks with embeddings in the workspace against a similarity threshold.
   */
  private async cosineSimilaritySearch(workspaceId: string, queryEmbedding: number[]): Promise<{ docs: Knowledge[]; topScore: number }> {
    const SIMILARITY_THRESHOLD = 0.60;
    const allDocs = await this.knowledgeModel
      .find({
        workspaceId,
        embedding: { $exists: true, $type: 'array', $ne: [] },
      })
      .select('docId title fileType chunkIndex content embedding')
      .lean()
      .exec();

    if (allDocs.length === 0) return { docs: [], topScore: 0 };

    const scoredDocs: { doc: Knowledge; score: number }[] = [];

    for (const doc of allDocs) {
      if (!doc.embedding || doc.embedding.length === 0) continue;
      const score = this.calculateCosineSimilarity(queryEmbedding, doc.embedding);
      if (score >= SIMILARITY_THRESHOLD) {
        scoredDocs.push({ doc: doc as unknown as Knowledge, score });
      }
    }

    if (scoredDocs.length === 0) {
      return { docs: [], topScore: 0 };
    }

    scoredDocs.sort((a, b) => b.score - a.score);
    const topScored = scoredDocs.slice(0, 4);

    return {
      docs: topScored.map((item) => item.doc),
      topScore: topScored[0]?.score || 0,
    };
  }

  private calculateCosineSimilarity(vecA: number[], vecB: number[]): number {
    if (!vecA.length || !vecB.length || vecA.length !== vecB.length) return 0;
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i++) {
      const a = vecA[i]!;
      const b = vecB[i]!;
      dotProduct += a * b;
      normA += a * a;
      normB += b * b;
    }

    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}
