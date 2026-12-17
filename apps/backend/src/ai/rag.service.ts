import { Injectable, Logger, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import crypto from 'crypto';
import { Readable } from 'node:stream';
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
import { R2StorageService } from '../storage/r2-storage.service.js';

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  yaml: 'application/x-yaml',
  yml: 'application/x-yaml',
  json: 'application/json',
  csv: 'text/csv',
  txt: 'text/plain',
};

export interface KnowledgeIngestResult {
  docId: string;
  totalChunks: number;
  title: string;
  r2Key?: string | null;
  originalFileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number;
  storageProvider?: 'r2' | 'inline' | 'mock';
  duplicate?: boolean;
}

export interface KnowledgeDeleteReport {
  deleted: boolean;
  deletedChunks: number;
  deletedR2Objects: number;
  releasedBytes: number;
  docIds: string[];
}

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
    @Optional() private readonly r2StorageService?: R2StorageService,
  ) { }

  private inferMimeType(fileType?: string | null, explicitMime?: string | null): string {
    if (explicitMime && explicitMime !== 'application/octet-stream') {
      return explicitMime;
    }
    const ext = (fileType || 'txt').toLowerCase().replace(/^\./, '');
    return EXT_TO_MIME[ext] || 'application/octet-stream';
  }

  private normalizeFileType(fileType?: string, fileName?: string): string {
    const raw = (fileType || fileName?.split('.').pop() || 'txt').toLowerCase().replace(/^\./, '');
    if (raw === 'yml') return 'yaml';
    if (raw === 'doc') return 'docx';
    if (['pdf', 'docx', 'yaml', 'json', 'csv', 'txt'].includes(raw)) return raw;
    return 'txt';
  }

  /**
   * Parses, stores original file in Cloudflare R2 (with atomic quota reservation),
   * chunks, vectorizes, and indexes multi-format documents (.pdf, .docx, .yaml, .json, .csv, .txt).
   */
  async ingestDocument(
    workspaceId: string,
    fileBuffer: Buffer,
    fileName: string,
    fileType: string,
    mimeType?: string,
  ): Promise<KnowledgeIngestResult> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      throw new BadRequestException('Uploaded knowledge document cannot be empty.');
    }

    const docId = `doc_${crypto.randomBytes(8).toString('hex')}`;
    const ext = this.normalizeFileType(fileType, fileName);
    const resolvedMimeType = this.inferMimeType(ext, mimeType);
    const fileSizeBytes = fileBuffer.length;

    this.logger.log(`[RagService] Ingesting multi-format document "${fileName}" (Type: ${ext}, ${fileSizeBytes} bytes) for workspace: ${workspaceId}`);

    // 1. Extract raw text from file buffer and chunk into 500-token overlapping blocks
    const fullText = await this.documentParserService.parseDocument(fileBuffer, fileName, ext);
    const chunks = this.chunkingService.splitText(fullText, 500, 50);

    // Filter duplicate chunks prior to reserving storage / uploading to R2
    const uniqueChunks: Array<{ chunkIndex: number; content: string; contentHash: string }> = [];
    let existingDuplicateDocId: string | undefined;
    for (const chunk of chunks) {
      const existingQuery = this.knowledgeModel.findOne({
        workspaceId,
        contentHash: chunk.contentHash,
      });
      const existing = await (typeof existingQuery?.select === 'function'
        ? existingQuery.select('_id docId').lean()
        : existingQuery);

      if (existing) {
        this.logger.debug(`[RagService] Skipping duplicate chunk hash ${chunk.contentHash} for "${fileName}"`);
        if (!existingDuplicateDocId && (existing as any).docId) {
          existingDuplicateDocId = (existing as any).docId;
        }
        continue;
      }
      uniqueChunks.push(chunk);
    }

    if (uniqueChunks.length === 0) {
      return {
        docId: existingDuplicateDocId || docId,
        totalChunks: 0,
        title: fileName,
        originalFileName: fileName,
        mimeType: resolvedMimeType,
        fileSizeBytes: 0,
        storageProvider: 'inline',
        duplicate: true,
      };
    }

    // 2. Atomically reserve workspace storage quota before uploading to R2
    let reserved = false;
    if (this.subscriptionLockService && typeof this.subscriptionLockService.reserveStorageQuota === 'function') {
      await this.subscriptionLockService.reserveStorageQuota(workspaceId, fileSizeBytes);
      reserved = true;
    }

    let r2Key: string | null = null;
    let storageProvider: 'r2' | 'inline' | 'mock' = 'inline';

    try {
      // 3. Upload original file to Cloudflare R2
      if (this.r2StorageService) {
        r2Key = this.r2StorageService.buildObjectKey(workspaceId, 'knowledge', fileName, docId);
        const uploadRes = await this.r2StorageService.uploadObject({
          key: r2Key,
          body: fileBuffer,
          contentType: resolvedMimeType,
          contentLength: fileSizeBytes,
          metadata: {
            workspaceId,
            docId,
            originalFileName: fileName,
          },
        });
        storageProvider = uploadRes.provider;
      }

      this.logger.log(`[RagService] Document split into ${uniqueChunks.length} new chunks. Generating Gemini 768-dim embeddings...`);

      // 4. Generate embeddings and store chunks linked to docId + R2 metadata
      let ingestedCount = 0;
      for (const chunk of uniqueChunks) {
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
          r2Key,
          originalFileName: fileName,
          mimeType: resolvedMimeType,
          fileSizeBytes,
          storageProvider,
        });
        ingestedCount++;
      }

      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.commitStorageReservation === 'function') {
        await this.subscriptionLockService.commitStorageReservation(workspaceId, fileSizeBytes);
      }

      return {
        docId,
        totalChunks: ingestedCount,
        title: fileName,
        r2Key,
        originalFileName: fileName,
        mimeType: resolvedMimeType,
        fileSizeBytes,
        storageProvider,
      };
    } catch (err) {
      if (r2Key && this.r2StorageService) {
        await this.r2StorageService.deleteObject(r2Key).catch((cleanupErr: any) =>
          this.logger.warn(`[RagService] Failed rolling back R2 object ${r2Key}: ${cleanupErr?.message}`),
        );
      }
      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.releaseStorageReservation === 'function') {
        await this.subscriptionLockService.releaseStorageReservation(workspaceId, fileSizeBytes).catch(() => {});
      }
      throw err;
    }
  }

  /**
   * Uploads raw text string as a document (stored in R2 and counted against quota when available)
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
    const safeTitle = (title || 'knowledge-note').trim();
    const originalFileName = safeTitle.endsWith('.txt') ? safeTitle : `${safeTitle}.txt`;
    const fileBuffer = Buffer.from(content || '', 'utf8');
    const fileSizeBytes = fileBuffer.length;

    let reserved = false;
    if (this.subscriptionLockService && typeof this.subscriptionLockService.reserveStorageQuota === 'function') {
      await this.subscriptionLockService.reserveStorageQuota(workspaceId, fileSizeBytes);
      reserved = true;
    }

    let r2Key: string | null = null;
    let storageProvider: 'r2' | 'inline' | 'mock' = 'inline';

    try {
      if (this.r2StorageService) {
        r2Key = this.r2StorageService.buildObjectKey(workspaceId, 'knowledge', originalFileName, docId);
        const uploadRes = await this.r2StorageService.uploadObject({
          key: r2Key,
          body: fileBuffer,
          contentType: 'text/plain; charset=utf-8',
          contentLength: fileSizeBytes,
          metadata: {
            workspaceId,
            docId,
            originalFileName,
          },
        });
        storageProvider = uploadRes.provider;
      }

      const embedding = await this.geminiService.generateEmbedding(content, { workspaceId, feature: 'embedding' });

      const created = await this.knowledgeModel.create({
        workspaceId,
        docId,
        title: safeTitle,
        fileType: 'txt',
        chunkIndex: 0,
        content,
        contentHash,
        embedding,
        r2Key,
        originalFileName,
        mimeType: 'text/plain',
        fileSizeBytes,
        storageProvider,
      });

      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.commitStorageReservation === 'function') {
        await this.subscriptionLockService.commitStorageReservation(workspaceId, fileSizeBytes);
      }

      return created;
    } catch (err) {
      if (r2Key && this.r2StorageService) {
        await this.r2StorageService.deleteObject(r2Key).catch(() => {});
      }
      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.releaseStorageReservation === 'function') {
        await this.subscriptionLockService.releaseStorageReservation(workspaceId, fileSizeBytes).catch(() => {});
      }
      throw err;
    }
  }

  /**
   * Retrieves the entire knowledge base chunks for a workspace
   */
  async getKnowledgeBase(workspaceId: string): Promise<KnowledgeDocument[]> {
    this.logger.log(`[RagService] Fetching knowledge base for workspace: ${workspaceId}`);

    return this.knowledgeModel
      .find({ workspaceId })
      .sort({ docId: 1, chunkIndex: 1 })
      .select(' -embedding')
      .exec();
  }

  /**
   * Retrieves unique Knowledge Base documents grouped by docId with R2 metadata & download endpoint.
   */
  async getKnowledgeDocuments(workspaceId: string): Promise<
    Array<{
      docId: string;
      id: string;
      title: string;
      originalFileName: string;
      fileType: string;
      mimeType: string;
      fileSizeBytes: number;
      r2Key: string | null;
      storageProvider: string;
      chunkCount: number;
      preview: string;
      downloadUrl: string;
      createdAt: Date | string | null;
    }>
  > {
    const chunks = await this.getKnowledgeBase(workspaceId);
    const grouped = new Map<string, any>();

    for (const chunk of chunks as any[]) {
      const key = chunk.docId || String(chunk._id);
      const existing = grouped.get(key);
      if (!existing) {
        grouped.set(key, {
          docId: key,
          id: String(chunk._id),
          title: chunk.title,
          originalFileName: chunk.originalFileName || chunk.title,
          fileType: chunk.fileType || 'txt',
          mimeType: chunk.mimeType || this.inferMimeType(chunk.fileType),
          fileSizeBytes: Number(chunk.fileSizeBytes ?? 0),
          r2Key: chunk.r2Key ?? null,
          storageProvider: chunk.storageProvider || 'inline',
          chunkCount: 1,
          preview: String(chunk.content || '').slice(0, 200),
          downloadUrl: `/api/ai/knowledge/${encodeURIComponent(key)}/download`,
          createdAt: chunk.createdAt || null,
        });
      } else {
        existing.chunkCount += 1;
        if (!existing.r2Key && chunk.r2Key) existing.r2Key = chunk.r2Key;
        if (!existing.fileSizeBytes && chunk.fileSizeBytes) {
          existing.fileSizeBytes = Number(chunk.fileSizeBytes);
        }
      }
    }

    return Array.from(grouped.values());
  }

  private buildDocOrChunkFilter(workspaceId: string, id: string): Record<string, any> {
    const filter: Record<string, any> = { workspaceId };
    if (Types.ObjectId.isValid(id)) {
      filter.$or = [{ _id: id }, { docId: id }];
    } else {
      filter.docId = id;
    }
    return filter;
  }

  /**
   * Resolves either a presigned R2 URL or an authenticated file stream for a knowledge document.
   */
  async getKnowledgeDownload(
    workspaceId: string,
    id: string,
    options: { mode?: 'stream' | 'url'; expiresInSeconds?: number } = {},
  ): Promise<
    | {
        mode: 'url';
        downloadUrl: string;
        expiresInSeconds: number;
        filename: string;
        mimeType: string;
        fileSizeBytes: number;
        storageProvider: 'r2' | 'inline' | 'mock';
        docId: string;
      }
    | {
        mode: 'stream';
        stream: Readable;
        filename: string;
        mimeType: string;
        contentLength?: number;
        docId: string;
      }
  > {
    const filter = this.buildDocOrChunkFilter(workspaceId, id);
    const matches = await this.knowledgeModel
      .find(filter)
      .sort({ chunkIndex: 1 })
      .select('-embedding')
      .exec();

    if (!matches || matches.length === 0) {
      throw new NotFoundException('Knowledge document not found');
    }

    const primary = matches[0] as any;
    const docId = primary.docId || String(primary._id);
    const filename =
      primary.originalFileName ||
      (primary.title?.includes('.') ? primary.title : `${primary.title || docId}.${primary.fileType || 'txt'}`);
    const mimeType = primary.mimeType || this.inferMimeType(primary.fileType);
    const fileSizeBytes = Number(primary.fileSizeBytes ?? 0);
    const expiresInSeconds = options.expiresInSeconds ?? 900;

    if (options.mode === 'url') {
      if (primary.r2Key && this.r2StorageService) {
        try {
          const signed = await this.r2StorageService.getSignedDownloadUrl(primary.r2Key, {
            expiresInSeconds,
            downloadFilename: filename,
            contentType: mimeType,
          });
          if (signed.provider === 'r2' && signed.url) {
            return {
              mode: 'url',
              downloadUrl: signed.url,
              expiresInSeconds: signed.expiresInSeconds,
              filename,
              mimeType,
              fileSizeBytes,
              storageProvider: 'r2',
              docId,
            };
          }
        } catch (err: any) {
          this.logger.warn(`[RagService] Could not generate signed URL for ${primary.r2Key}: ${err?.message}`);
        }
      }

      return {
        mode: 'url',
        downloadUrl: `/api/ai/knowledge/${encodeURIComponent(docId)}/download?mode=stream`,
        expiresInSeconds,
        filename,
        mimeType,
        fileSizeBytes,
        storageProvider: (primary.storageProvider as any) || 'inline',
        docId,
      };
    }

    if (primary.r2Key && this.r2StorageService) {
      try {
        const streamRes = await this.r2StorageService.getObjectStream(primary.r2Key);
        return {
          mode: 'stream',
          stream: streamRes.stream,
          filename,
          mimeType: streamRes.contentType || mimeType,
          contentLength: fileSizeBytes || streamRes.contentLength,
          docId,
        };
      } catch (err: any) {
        this.logger.warn(`[RagService] R2 stream fallback to DB chunks for docId=${docId}: ${err?.message}`);
      }
    }

    const allDocChunks = await this.knowledgeModel
      .find({ workspaceId, docId })
      .sort({ chunkIndex: 1 })
      .select('-embedding')
      .exec();

    const fullText = (allDocChunks.length > 0 ? allDocChunks : matches)
      .map((c: any) => c.content)
      .join('\n\n');
    const buf = Buffer.from(fullText, 'utf8');

    return {
      mode: 'stream',
      stream: Readable.from(buf),
      filename,
      mimeType: 'text/plain; charset=utf-8',
      contentLength: buf.length,
      docId,
    };
  }

  /**
   * Deletes knowledge chunks/document by ID or docId, removes orphaned R2 objects,
   * and decrements workspace storageUsedBytes.
   */
  async deleteKnowledgeDocWithReport(workspaceId: string, id: string): Promise<KnowledgeDeleteReport> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
    }
    this.logger.log(`[RagService] Deleting knowledge document: ${id} in workspace: ${workspaceId}`);
    const filter = this.buildDocOrChunkFilter(workspaceId, id);

    // Collect metadata of chunks being deleted prior to deleteMany
    let chunksToDelete: any[] = [];
    try {
      const findQuery = this.knowledgeModel.find(filter);
      if (findQuery && typeof findQuery.sort === 'function') {
        chunksToDelete = await findQuery.sort({ chunkIndex: 1 }).select('-embedding').exec();
      }
    } catch {
      chunksToDelete = [];
    }

    const res = await this.knowledgeModel.deleteMany(filter);
    const deletedChunks = res.deletedCount || 0;
    if (deletedChunks === 0) {
      return {
        deleted: false,
        deletedChunks: 0,
        deletedR2Objects: 0,
        releasedBytes: 0,
        docIds: [],
      };
    }

    const docIdsSet = new Set<string>();
    const r2Targets = new Map<string, number>();
    const inlineDocSizes = new Map<string, number>();

    for (const chunk of chunksToDelete) {
      const docId = chunk?.docId || String(chunk?._id || '');
      if (docId) docIdsSet.add(docId);
      const size = Math.max(0, Number(chunk?.fileSizeBytes ?? 0));
      if (chunk?.r2Key) {
        if (!r2Targets.has(chunk.r2Key)) {
          r2Targets.set(chunk.r2Key, size);
        }
      } else if (docId && size > 0 && !inlineDocSizes.has(docId)) {
        inlineDocSizes.set(docId, size);
      }
    }

    let deletedR2Objects = 0;
    let releasedBytes = 0;

    for (const [r2Key, sizeBytes] of r2Targets.entries()) {
      const remaining =
        typeof this.knowledgeModel.countDocuments === 'function'
          ? await this.knowledgeModel.countDocuments({ workspaceId, r2Key })
          : 0;
      if (remaining === 0) {
        if (this.r2StorageService) {
          try {
            await this.r2StorageService.deleteObject(r2Key);
            deletedR2Objects++;
          } catch (err: any) {
            this.logger.warn(`[RagService] Failed deleting R2 object ${r2Key}: ${err?.message}`);
          }
        }
        if (
          sizeBytes > 0 &&
          this.subscriptionLockService &&
          typeof this.subscriptionLockService.decrementStorageUsage === 'function'
        ) {
          await this.subscriptionLockService.decrementStorageUsage(workspaceId, sizeBytes);
          releasedBytes += sizeBytes;
        }
      }
    }

    for (const [docId, sizeBytes] of inlineDocSizes.entries()) {
      const remaining =
        typeof this.knowledgeModel.countDocuments === 'function'
          ? await this.knowledgeModel.countDocuments({ workspaceId, docId })
          : 0;
      if (
        remaining === 0 &&
        sizeBytes > 0 &&
        this.subscriptionLockService &&
        typeof this.subscriptionLockService.decrementStorageUsage === 'function'
      ) {
        await this.subscriptionLockService.decrementStorageUsage(workspaceId, sizeBytes);
        releasedBytes += sizeBytes;
      }
    }

    return {
      deleted: true,
      deletedChunks,
      deletedR2Objects,
      releasedBytes,
      docIds: Array.from(docIdsSet),
    };
  }

  /**
   * Deletes a knowledge document by ID or docId
   */
  async deleteKnowledgeDoc(workspaceId: string, id: string): Promise<boolean> {
    const report = await this.deleteKnowledgeDocWithReport(workspaceId, id);
    return report.deleted;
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
        const conversation = await this.conversationModel.findOne({ _id: conversationId, workspaceId });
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
        await this.conversationModel.findOneAndUpdate(
          { _id: conversationId, workspaceId },
          {
            isHumanTakeover: true,
            needsHumanIntervention: true,
            status: 'open',
          },
        ).catch((err: any) => this.logger.warn(`[RagService] Could not escalate conversation ${conversationId}: ${err.message}`));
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
        const resolvedStartH = Number.isFinite(startH) ? startH : 9;
        const resolvedStartM = Number.isFinite(startM) ? startM : 0;
        const resolvedEndH = Number.isFinite(endH) ? endH : 18;
        const resolvedEndM = Number.isFinite(endM) ? endM : 0;
        const isWithinHours =
          isWorkDay &&
          currentTimeMinutes >= resolvedStartH * 60 + resolvedStartM &&
          currentTimeMinutes < resolvedEndH * 60 + resolvedEndM;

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
        await this.conversationModel.findOneAndUpdate(
          { _id: conversationId, workspaceId },
          {
            isHumanTakeover: true,
            needsHumanIntervention: true,
            status: 'open',
          },
        ).catch((e: any) => this.logger.warn(`[RagService] Could not escalate conversation ${conversationId}: ${e.message}`));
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
