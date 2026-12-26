import { Injectable, OnModuleInit, OnModuleDestroy, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QueueService, QueueName, UnifiedWorker } from '../queue.service.js';
import { WhisperService } from '../../ai/whisper.service.js';
import { SubscriptionLockService, PlatformFeature } from '../../common/services/subscription-lock.service.js';
import { AiUsageService } from '../../ai/ai-usage.service.js';
import { Message, MessageDocument } from '../../database/schemas/message.schema.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { decrypt } from '../../lib/utils/encryption.js';
import { ExecutionTraceService } from '../../execution-traces/execution-trace.service.js';

export interface TranscribeVoiceJobData {
  messageId: string;
  mediaId?: string;
  workspaceId?: string;
}

@Injectable()
export class AudioWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AudioWorker.name);
  private worker: UnifiedWorker;

  constructor(
    private readonly queueService: QueueService,
    private readonly whisperService: WhisperService,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly aiUsageService?: AiUsageService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  onModuleInit() {
    this.worker = this.queueService.createWorker(
      QueueName.AUDIO_PROCESSOR,
      async (job: any) => {
        return this.processJob(job);
      },
      {
        concurrency: 5,
      },
    );

    this.worker.on('completed', (job: any) => {
      this.logger.log(`[AudioWorker] Audio transcription job completed: ${job.id}`);
    });

    this.worker.on('failed', (job: any, err: any) => {
      this.logger.error(`[AudioWorker] Audio transcription failed for job ${job?.id}: ${err?.message || err}`);
    });

    this.logger.log('[AudioWorker] Registered worker for queue: AUDIO_PROCESSOR (concurrency: 5)');
  }

  async processJob(job: any): Promise<any> {
    const { messageId, mediaId } = job.data as TranscribeVoiceJobData;
    let workspaceId = job.data.workspaceId;

    this.logger.log(`[AudioWorker] Processing voice transcription job ${job.id} for message: ${messageId}`);

    if (!messageId) {
      this.logger.warn(`[AudioWorker] Job ${job.id} missing messageId`);
      return { skipped: true, reason: 'missing_message_id' };
    }

    // 1. Resolve workspaceId if not provided directly in job payload
    let messageDoc: MessageDocument | null = null;
    if (!workspaceId) {
      messageDoc = await this.messageModel.findById(messageId).exec();
      if (!messageDoc) {
        this.logger.warn(`[AudioWorker] Message '${messageId}' not found in database.`);
        return { skipped: true, reason: 'message_not_found' };
      }
      workspaceId = messageDoc.workspaceId.toString();
    }

    // 2. Subscription lock check (service-level defense)
    if (this.subscriptionLockService) {
      const allowed = await this.subscriptionLockService.hasFeatureAccess(workspaceId, PlatformFeature.AI_FEATURES);
      if (!allowed) {
        this.logger.warn(`[AudioWorker] Skipping transcription for workspace ${workspaceId}: AI_FEATURES locked for current plan`);
        return { skipped: true, reason: 'subscription_locked' };
      }
    }

    // 3. AI Token Limiting & Spend Cap enforcement
    const estimatedTokens = 250; // Standard 15-30s WhatsApp voice note estimate
    if (this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(workspaceId, estimatedTokens);
    }

    // 4. Retrieve audio binary buffer (Meta Graph API or Mock fallback)
    const audioBuffer = await this.fetchAudioBuffer(workspaceId, mediaId);

    // 5. Execute transcription via WhisperService
    const tStart = Date.now();
    const transcript = await this.whisperService.transcribeAudio(messageId, audioBuffer);
    await this.traceService?.withTrace(
      {
        category: 'ai_operation',
        operation: 'ai.voice_transcription',
        title: `Voice Note Transcription (${messageId})`,
        workspaceId,
        messageId,
        source: 'audio_worker',
        requestPayload: { messageId, mediaId, audioBytes: audioBuffer.length },
        tags: ['whisper', 'audio'],
      },
      async (traceId) => {
        await this.traceService!.recordStep(
          {
            stage: 'ai_whisper',
            name: 'Transcribe Audio via WhisperService',
            component: 'AudioWorker',
            status: 'success',
            durationMs: Date.now() - tStart,
            summary: `Transcribed ${audioBuffer.length} bytes (${transcript.length} chars)`,
            input: { messageId, mediaId, audioBytes: audioBuffer.length },
            output: { transcript },
          },
          traceId,
        );
      },
    );

    // 6. Record usage metrics
    if (this.aiUsageService) {
      const completionTokens = Math.max(10, Math.ceil(transcript.length / 4));
      await this.aiUsageService.recordUsage({
        workspaceId,
        feature: 'transcription',
        model: 'whisper-1',
        promptTokens: estimatedTokens,
        completionTokens,
      });
    }

    return {
      messageId,
      workspaceId,
      transcript,
      success: true,
    };
  }

  /**
   * Fetches the binary audio buffer for a given WhatsApp mediaId, or provides a fallback in mock mode.
   */
  private async fetchAudioBuffer(workspaceId: string, mediaId?: string): Promise<Buffer> {
    const isMock = process.env.MOCK_SERVICES === 'true';

    if (isMock || !mediaId) {
      return Buffer.from('MOCK_AUDIO_BINARY_STREAM_OGG_PAYLOAD');
    }

    try {
      const workspace = await this.workspaceModel.findById(workspaceId).exec();
      const rawToken = workspace?.waba?.accessToken;
      if (!rawToken) {
        this.logger.warn(`[AudioWorker] No WABA accessToken found for workspace ${workspaceId}, using mock audio`);
        return Buffer.from('MOCK_AUDIO_BINARY_STREAM_OGG_PAYLOAD');
      }

      const token = decrypt(rawToken);

      // Meta Graph API step 1: Retrieve media download URL
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });

      if (!metaRes.ok) {
        throw new Error(`Failed to retrieve media URL from Meta: ${metaRes.statusText}`);
      }

      const metaData = (await metaRes.json()) as any;
      if (!metaData.url) {
        throw new Error('Meta did not return a valid media download URL');
      }

      // Meta Graph API step 2: Download raw audio binary
      const audioRes = await fetch(metaData.url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });

      if (!audioRes.ok) {
        throw new Error(`Failed to download audio bytes: ${audioRes.statusText}`);
      }

      const arrayBuf = await audioRes.arrayBuffer();
      return Buffer.from(arrayBuf);
    } catch (err: any) {
      this.logger.error(`[AudioWorker] Failed to download audio from Meta: ${err.message}. Using fallback.`);
      return Buffer.from('MOCK_AUDIO_BINARY_STREAM_OGG_PAYLOAD');
    }
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
      this.logger.log('[AudioWorker] Closed connection');
    }
  }
}
