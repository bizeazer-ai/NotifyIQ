import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'node:stream';
import { Workspace, WorkspaceDocument } from '../database/schemas/workspace.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { Message, MessageDocument } from '../database/schemas/message.schema.js';
import { ErrorRetryLog, ErrorRetryLogDocument } from '../database/schemas/error-retry-log.schema.js';
import { Campaign, CampaignDocument, ICampaignFlow, IFlowStep, IFlowTransition } from '../database/schemas/campaign.schema.js';
import { Flow, FlowDocument } from '../database/schemas/flow.schema.js';
import { CampaignFlowSession, CampaignFlowSessionDocument } from '../database/schemas/campaign-flow-session.schema.js';
import { WhatsappFlow, WhatsappFlowDocument } from '../database/schemas/whatsapp-flow.schema.js';
import {
  WhatsappFlowDispatch,
  WhatsappFlowDispatchDocument,
  WhatsappFlowSubmission,
  WhatsappFlowSubmissionDocument,
} from '../database/schemas/whatsapp-flow-submission.schema.js';
import { QueueService, QueueName } from '../queues/queue.service.js';
import { LaunchCampaignDto } from './dto/launch-campaign.dto.js';
import { decrypt } from '../lib/utils/encryption.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { env } from '@notifyiq/config';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';
import { R2StorageService } from '../storage/r2-storage.service.js';
import { ExecutionTraceService } from '../execution-traces/execution-trace.service.js';

export interface SendMessageDto {
  to: string; // Recipient phone number in E.164 format (e.g., "+919876543210")
  body: string;
}

export interface SendMediaDto {
  to: string;
  type: 'image' | 'document' | 'video' | 'audio';
  mediaUrl: string;
  caption?: string;
  filename?: string;
  mediaKey?: string;
  mimeType?: string;
}

export interface SendTemplateDto {
  to: string;
  templateName: string;
  languageCode?: string;
  components?: any[];
  renderedBody?: string;
  mediaUrl?: string;
}

export interface SendInteractiveFlowParams {
  to: string;
  flowId: string;
  flowToken: string;
  ctaText?: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  flowAction?: 'navigate' | 'data_exchange';
  initialScreen?: string;
  initialData?: Record<string, any>;
  draftMode?: boolean;
}

export interface SendInteractiveButtonsParams {
  to: string;
  bodyText: string;
  headerText?: string;
  footerText?: string;
  buttons: Array<{ id: string; title: string }>;
}

export interface SendInteractiveListParams {
  to: string;
  bodyText: string;
  headerText?: string;
  footerText?: string;
  buttonText?: string;
  sections: Array<{
    title: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
}

@Injectable()
export class MessagesService {
  private static readonly outboundActorAls = new AsyncLocalStorage<'human' | 'automation'>();
  private static readonly templateLanguageCache = new Map<string, { lang: string; expiresAt: number }>();
  private readonly logger = new Logger(MessagesService.name);

  static runAsAutomation<T>(fn: () => Promise<T>): Promise<T> {
    return MessagesService.outboundActorAls.run('automation', fn);
  }

  static invalidateTemplateLanguageCache(businessAccountId?: string, templateName?: string) {
    if (!businessAccountId || !templateName) {
      MessagesService.templateLanguageCache.clear();
      return;
    }
    MessagesService.templateLanguageCache.delete(`${businessAccountId}:${templateName}`);
  }
  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(ErrorRetryLog.name) private readonly errorRetryLogModel: Model<ErrorRetryLogDocument>,
    @Optional() @InjectModel(Campaign.name) private readonly campaignModel: Model<CampaignDocument> | undefined,
    @Optional() @InjectModel(Flow.name) private readonly flowModel: Model<FlowDocument> | undefined,
    @Optional() @InjectModel(CampaignFlowSession.name) private readonly campaignFlowSessionModel: Model<CampaignFlowSessionDocument> | undefined,
    private readonly socketGateway: SocketGateway,
    private readonly queueService: QueueService,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() @InjectModel(WhatsappFlow.name) private readonly whatsappFlowModel?: Model<WhatsappFlowDocument>,
    @Optional() @InjectModel(WhatsappFlowDispatch.name) private readonly whatsappFlowDispatchModel?: Model<WhatsappFlowDispatchDocument>,
    @Optional() @InjectModel(WhatsappFlowSubmission.name) private readonly whatsappFlowSubmissionModel?: Model<WhatsappFlowSubmissionDocument>,
    @Optional() private readonly r2StorageService?: R2StorageService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) { }

  private async runOutboundWithTrace(
    workspaceId: string,
    operation: string,
    title: string,
    to: string,
    requestPayload: any,
    fn: () => Promise<MessageDocument>,
  ): Promise<MessageDocument> {
    if (!this.traceService) {
      return fn();
    }
    const normalizedPhone = to.startsWith('+') ? to : `+${to}`;
    return this.traceService.withTrace(
      {
        category: 'outbound_message',
        operation,
        title,
        workspaceId,
        actorPhone: normalizedPhone,
        source: 'messages_service',
        requestPayload,
        tags: [operation],
      },
      async (traceId) => {
        const msg = await fn();
        await this.traceService!.updateTraceMeta(traceId, {
          messageId: msg?._id?.toString?.() || null,
          waMessageId: (msg as any)?.waMessageId || null,
          conversationId: (msg as any)?.conversationId?.toString?.() || null,
        });
        return msg;
      },
    );
  }

  private async postMetaWithTrace(
    metaUrl: string,
    decryptedToken: string | undefined,
    requestBody: Record<string, any>,
    stepName: string,
  ): Promise<{ response: Response; data: any }> {
    const startMs = Date.now();
    const response = await this.metaFetch(metaUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${decryptedToken || ''}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
    const data = (await response.json()) as any;
    const durationMs = Date.now() - startMs;
    const ok = Boolean(response.ok && data?.messages?.[0]?.id);

    await this.traceService?.recordStep({
      stage: 'meta_api_call',
      name: stepName,
      component: 'MessagesService',
      status: ok ? 'success' : 'failed',
      durationMs,
      summary: ok
        ? `HTTP ${response.status} → wamid: ${data.messages[0].id}`
        : `HTTP ${response.status}: ${data?.error?.message || 'Meta API error'}`,
      input: {
        method: 'POST',
        url: metaUrl,
        payload: requestBody,
      },
      output: {
        statusCode: response.status,
        ok: response.ok,
        body: data,
      },
      error: ok ? null : data?.error || `Meta API HTTP ${response.status}`,
      metadata: {
        url: metaUrl,
        statusCode: response.status,
        waMessageId: data?.messages?.[0]?.id || null,
      },
    });

    return { response, data };
  }

  /**
   * Internal fetch wrapper ensuring strict 10s AbortSignal timeout on all Meta Graph API calls
   */
  private async metaFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
    const signal = init.signal || AbortSignal.timeout(10000);
    return fetch(url, { ...init, signal });
  }

  /**
   * Helper: Resolves the actual WhatsApp Cloud API Phone Number ID.
   * Prevents using WABA / Business Account IDs (such as 1084973887457304) which Meta rejects for /media and /messages.
   */
  private async resolveRealPhoneNumberId(
    workspace: WorkspaceDocument,
    decryptedToken?: string,
  ): Promise<string> {
    const waba = workspace.waba;
    let phoneNumberId = waba?.phoneNumberId;
    const businessAccountId = waba?.businessAccountId;

    const isInvalidOrWabaId =
      !phoneNumberId ||
      phoneNumberId === businessAccountId

    if (isInvalidOrWabaId) {
      const targetWabaId = businessAccountId;
      const token = decryptedToken || env.META_ACCESS_TOKEN;
      if (token) {
        try {
          const phoneRes = await this.metaFetch(
            `https://graph.facebook.com/v20.0/${targetWabaId}/phone_numbers`,
            {
              headers: { Authorization: `Bearer ${token}` },
            },
          );
          const phoneData = (await phoneRes.json()) as any;
          if (phoneData?.data?.[0]?.id) {
            phoneNumberId = phoneData.data[0].id;
            if (workspace.waba) {
              workspace.waba.phoneNumberId = phoneNumberId;
              if (!workspace.waba.businessAccountId) {
                workspace.waba.businessAccountId = targetWabaId;
              }
              if (typeof this.workspaceModel?.updateOne === 'function') {
                await this.workspaceModel
                  .updateOne(
                    { _id: workspace._id },
                    {
                      $set: {
                        'waba.phoneNumberId': phoneNumberId,
                        ...(targetWabaId ? { 'waba.businessAccountId': targetWabaId } : {}),
                      },
                    },
                  )
                  .catch(() => {});
              } else if (typeof workspace.save === 'function') {
                await workspace.save();
              }
            }
          }
        } catch (err: any) {
          this.logger.warn(`Could not auto-resolve phone number ID from Meta API: ${err?.message || err}`);
        }
      }

    }

    return phoneNumberId || "";
  }

  /**
   * Validates workspace, WABA configurations, contact consent, and 24h service window.
   */
  private async prepareOutboundContext(workspaceId: string, recipientPhone: string, isTemplate = false) {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const waba = workspace.waba;
    if (!waba) {
      throw new BadRequestException('WABA configuration is incomplete. Please connect your WABA.');
    }

    const isMock = process.env.MOCK_SERVICES === 'true';
    const isDevToken = process.env.DEV_TOKEN === "true";
    let decryptedToken = env.META_ACCESS_TOKEN;
    if (!isDevToken && waba.accessToken) {
      try {
        decryptedToken = decrypt(waba.accessToken) || env.META_ACCESS_TOKEN;
      } catch (err: any) {
        this.logger.warn(`Failed decrypting workspace WABA token, falling back to META_ACCESS_TOKEN: ${err?.message || err}`);
        decryptedToken = env.META_ACCESS_TOKEN;
      }
    }

    const phoneNumberId = await this.resolveRealPhoneNumberId(workspace, decryptedToken);
    if (!phoneNumberId && !isMock) {
      throw new BadRequestException('WABA Phone Number ID is missing. Please configure your phone number.');
    }
    const businessAccountId = waba.businessAccountId || '1084973887457304';

    const phone = recipientPhone.startsWith('+') ? recipientPhone : `+${recipientPhone}`;
    let contact = await this.contactModel.findOne({ workspaceId, phone });

    if (contact) {
      if (contact.optedOut) {
        throw new ForbiddenException('Cannot send message. Recipient has opted out of WhatsApp communications.');
      }
      if (contact.deletionRequestedAt) {
        throw new ForbiddenException('Cannot send message. Recipient has requested data erasure.');
      }
    } else {
      contact = await this.contactModel.create({
        workspaceId,
        phone,
        name: 'WhatsApp User',
        consentGiven: false,
      });
    }

    let conversation = await this.conversationModel.findOne({
      workspaceId,
      contactId: contact._id.toString(),
      phoneNumberId,
    });

    const actor = MessagesService.outboundActorAls.getStore() ?? 'human';
    const isHumanActor = actor === 'human';

    if (!conversation) {
      conversation = await this.conversationModel.create({
        workspaceId,
        contactId: contact._id.toString(),
        phoneNumberId,
        lastMessageAt: new Date(),
        sentiment: 'neutral',
        isHumanTakeover: isHumanActor,
      });
    } else {
      if (!isTemplate && conversation.windowExpiresAt && new Date() > conversation.windowExpiresAt) {
        throw new BadRequestException(
          'The 24-hour WhatsApp customer service window has expired for this contact. Please send an approved Meta Template Message to re-engage.',
        );
      }
      conversation.lastMessageAt = new Date();
      if (isHumanActor) {
        conversation.isHumanTakeover = true;
      }
      await conversation.save();

      if (isHumanActor) {
        this.socketGateway.emitToWorkspace(workspaceId, 'conversation.ai_toggled', {
          conversationId: conversation._id.toString(),
          isHumanTakeover: true,
        });
      }
    }

    const resultCtx = {
      workspace,
      waba,
      decryptedToken,
      phoneNumberId,
      businessAccountId,
      phone,
      contact,
      conversation,
      isMock,
    };

    await this.traceService?.updateTraceMeta(undefined, {
      workspaceId,
      workspaceName: (workspace as any).name || null,
      actorPhone: phone,
      conversationId: conversation._id.toString(),
    });
    await this.traceService?.recordStep({
      stage: 'prepare_context',
      name: 'Validate WABA, Contact Consent & 24h Window',
      component: 'MessagesService',
      status: 'success',
      summary: `Resolved phoneNumberId=${phoneNumberId || 'mock'}, conv=${conversation._id.toString()}, isTemplate=${isTemplate}`,
      input: { workspaceId, recipientPhone: phone, isTemplate },
      output: {
        phoneNumberId,
        businessAccountId,
        contactId: contact._id.toString(),
        conversationId: conversation._id.toString(),
        windowExpiresAt: conversation.windowExpiresAt || null,
        isMock,
      },
    });

    return resultCtx;
  }

  async sendTextMessage(workspaceId: string, dto: SendMessageDto): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      'message.send_text',
      `Outbound Text to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, false);

        let waMessageId = '';

        if (!isMock) {
          try {
            const metaUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;

            const { response, data } = await this.postMetaWithTrace(
              metaUrl,
              decryptedToken,
              {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: phone.replace('+', ''),
                type: 'text',
                text: {
                  body: dto.body,
                },
              },
              'POST Meta Graph API /messages (Text)',
            );

            if (!response.ok || !data.messages?.[0]?.id) {
              const errMsg = data.error?.message || `Meta Graph API error (Code: ${data.error?.code || response.status})`;
              this.logger.warn(`Meta Cloud API outbound transmission failed: ${errMsg}`);

              const isTransient =
                response.status === 429 ||
                response.status >= 500 ||
                data.error?.code === 131056 ||
                data.error?.code === 130429;

              if (isTransient) {
                this.logger.warn('Transient Meta error encountered. Scheduling background retry...');
                const pendingMsg = await this.messageModel.create({
                  workspaceId,
                  conversationId: conversation._id.toString(),
                  waMessageId: `wamid.retry_${crypto.randomBytes(8).toString('hex')}`,
                  direction: 'outbound',
                  type: 'text',
                  status: 'pending',
                  body: dto.body,
                });

                const errorLog = await this.errorRetryLogModel.create({
                  workspaceId,
                  messageId: pendingMsg._id.toString(),
                  payload: {
                    phoneNumberId,
                    to: phone,
                    type: 'text',
                    body: dto.body,
                  },
                  attemptCount: 1,
                  maxAttempts: 4,
                  status: 'pending',
                  nextRetryAt: new Date(Date.now() + 60000),
                  lastError: errMsg,
                  errorTrace: data,
                });

                await this.queueService.addJob(
                  QueueName.ERROR_RETRY,
                  'retry-failed-meta-call',
                  { errorRetryLogId: errorLog._id.toString() },
                  undefined,
                  { delay: 60000 },
                );

                await this.traceService?.recordStep({
                  stage: 'error_retry',
                  name: 'Schedule Transient Meta Error Retry',
                  component: 'MessagesService',
                  status: 'warning',
                  summary: `Queued retry job for ${errMsg}`,
                  input: { errorRetryLogId: errorLog._id.toString(), delayMs: 60000 },
                  output: { messageId: pendingMsg._id.toString(), status: 'pending' },
                });

                this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
                  message: pendingMsg,
                  contact,
                  conversation,
                });

                return pendingMsg;
              }

              throw new BadRequestException(errMsg);
            }

            waMessageId = data.messages[0].id;
          } catch (err: any) {
            if (err instanceof BadRequestException) {
              throw err;
            }
            this.logger.error(`Outbound dispatch error: ${err?.message || err}`);
            throw new BadRequestException(err instanceof Error ? err.message : 'Meta dispatch failed');
          }
        } else {
          waMessageId = `wamid.mock_outbound_${crypto.randomBytes(16).toString('hex')}`;
          await this.traceService?.recordStep({
            stage: 'meta_api_call',
            name: 'Simulated Meta Text Send (Mock Mode)',
            component: 'MessagesService',
            status: 'skipped',
            summary: `Mock wamid: ${waMessageId}`,
            input: { to: phone, type: 'text', body: dto.body },
            output: { waMessageId, mock: true },
          });
        }

        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: 'text',
          status: 'sent',
          body: dto.body,
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        await this.traceService?.recordStep({
          stage: 'db_save_and_emit',
          name: 'Persist Outbound Message & Emit Socket Event',
          component: 'MessagesService',
          status: 'success',
          summary: `Saved message ${messageRecord._id.toString()} (${waMessageId})`,
          input: { waMessageId, direction: 'outbound', type: 'text' },
          output: { messageId: messageRecord._id.toString(), status: 'sent', socketEvent: 'message.sent' },
        });

        return messageRecord;
      },
    );
  }

  private safeWorkspacePrefix(workspaceId: string): string {
    return `workspaces/${String(workspaceId || '').replace(/[^a-zA-Z0-9_-]/g, '_')}/`;
  }

  private assertWorkspaceScopedMediaKey(workspaceId: string, key: string): string {
    const cleanKey = this.r2StorageService
      ? this.r2StorageService.validateKey(key)
      : String(key || '').trim().replace(/^\/+/, '');
    const expectedPrefix = this.safeWorkspacePrefix(workspaceId);
    if (!cleanKey.startsWith(expectedPrefix)) {
      throw new ForbiddenException('Access denied to storage key outside your workspace.');
    }
    return cleanKey;
  }

  private extractKeyFromMediaUrl(mediaUrl?: string | null): string | null {
    if (!mediaUrl) return null;
    try {
      const parsed = new URL(mediaUrl, 'http://localhost');
      const keyParam = parsed.searchParams.get('key');
      if (keyParam) return keyParam;
    } catch {
      // Ignore URL parse error and check regex
    }
    return null;
  }

  private inferMimeTypeFromExtension(filenameOrExt: string): string {
    const ext = path.extname(filenameOrExt || '').toLowerCase() || `.${filenameOrExt.toLowerCase().replace(/^\./, '')}`;
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.png') return 'image/png';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.mp4') return 'video/mp4';
    if (ext === '.3gp' || ext === '.3gpp') return 'video/3gpp';
    if (ext === '.mp3') return 'audio/mpeg';
    if (ext === '.ogg') return 'audio/ogg';
    if (ext === '.aac') return 'audio/aac';
    if (ext === '.wav') return 'audio/wav';
    if (ext === '.pdf') return 'application/pdf';
    if (ext === '.txt') return 'text/plain';
    if (ext === '.csv') return 'text/csv';
    return 'application/octet-stream';
  }

  private inferExtensionFromMime(mimeType: string): string {
    const m = (mimeType || '').toLowerCase();
    if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
    if (m.includes('png')) return '.png';
    if (m.includes('webp')) return '.webp';
    if (m.includes('ogg')) return '.ogg';
    if (m.includes('mp4')) return '.mp4';
    if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
    if (m.includes('aac')) return '.aac';
    if (m.includes('wav')) return '.wav';
    if (m.includes('pdf')) return '.pdf';
    if (m.includes('csv')) return '.csv';
    if (m.includes('text/plain')) return '.txt';
    return '.bin';
  }

  generateSignedMediaToken(
    workspaceId: string,
    mediaId: string,
    key?: string | null,
    expiresInSeconds = 3600,
  ): { exp: number; sig: string; url: string } {
    const exp = Date.now() + expiresInSeconds * 1000;
    const payload = `${workspaceId}:${mediaId}:${key || ''}:${exp}`;
    const sig = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('hex');
    const qs = new URLSearchParams({
      ws: workspaceId,
      exp: String(exp),
      sig,
      ...(key ? { key } : {}),
    });
    return {
      exp,
      sig,
      url: `/api/messages/media/signed/${encodeURIComponent(mediaId)}?${qs.toString()}`,
    };
  }

  verifySignedMediaToken(params: {
    workspaceId?: string;
    mediaId: string;
    key?: string;
    exp?: string;
    sig?: string;
  }): { workspaceId: string; key?: string } {
    const { workspaceId, mediaId, key, exp, sig } = params;
    if (!workspaceId || !exp || !sig) {
      throw new UnauthorizedException('Missing signed media parameters.');
    }
    const expMs = Number(exp);
    if (!Number.isFinite(expMs) || Date.now() > expMs) {
      throw new UnauthorizedException('Signed media URL has expired.');
    }
    const payload = `${workspaceId}:${mediaId}:${key || ''}:${expMs}`;
    const expectedSig = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('hex');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new UnauthorizedException('Invalid signed media signature.');
    }
    return {
      workspaceId,
      key: key ? this.assertWorkspaceScopedMediaKey(workspaceId, key) : undefined,
    };
  }

  /**
   * Uploads media buffer to Cloudflare R2 (with atomic workspace storage quota reservation)
   * and streams to Meta Cloud API /media when configured — zero local disk usage.
   */
  async uploadMediaBuffer(
    workspaceId: string,
    fileBuffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<{
    mediaId: string;
    key: string | null;
    url: string;
    signedUrl: string;
    metaUrl?: string;
    filename: string;
    mimeType: string;
    size: number;
    storageProvider: 'r2' | 'mock';
  }> {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new BadRequestException('Uploaded media file cannot be empty.');
    }

    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const sizeBytes = fileBuffer.length;
    const safeFilename = path.basename(filename || 'attachment');
    const resolvedMime = (mimeType || this.inferMimeTypeFromExtension(safeFilename)).toLowerCase();

    // 1. Atomic storage quota reservation prior to R2 upload
    let reserved = false;
    if (this.subscriptionLockService && typeof this.subscriptionLockService.reserveStorageQuota === 'function') {
      await this.subscriptionLockService.reserveStorageQuota(workspaceId, sizeBytes);
      reserved = true;
    }

    let mediaKey: string | null = null;
    let storageProvider: 'r2' | 'mock' = 'mock';

    try {
      if (this.r2StorageService) {
        mediaKey = this.r2StorageService.buildObjectKey(workspaceId, 'media', safeFilename);
        const uploadRes = await this.r2StorageService.uploadObject({
          key: mediaKey,
          body: fileBuffer,
          contentType: resolvedMime,
          contentLength: sizeBytes,
          metadata: {
            workspaceId,
            originalFilename: safeFilename,
          },
        });
        storageProvider = uploadRes.provider;
      }

      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.commitStorageReservation === 'function') {
        await this.subscriptionLockService.commitStorageReservation(workspaceId, sizeBytes);
      }
    } catch (err) {
      if (mediaKey && this.r2StorageService) {
        await this.r2StorageService.deleteObject(mediaKey).catch(() => {});
      }
      if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.releaseStorageReservation === 'function') {
        await this.subscriptionLockService.releaseStorageReservation(workspaceId, sizeBytes).catch(() => {});
      }
      throw err;
    }

    // 2. Upload to Meta WhatsApp Cloud API /media from memory buffer (no disk temp file)
    const waba = workspace.waba;
    const isMock = process.env.MOCK_SERVICES === 'true';

    let decryptedToken = env.META_ACCESS_TOKEN;
    if (!decryptedToken && waba?.accessToken) {
      try {
        decryptedToken = decrypt(waba.accessToken);
      } catch {
        decryptedToken = env.META_ACCESS_TOKEN;
      }
    }

    const phoneNumberId = await this.resolveRealPhoneNumberId(workspace, decryptedToken);

    let mediaId = `r2_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    if (isMock) {
      mediaId = `mock_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    }
    let metaUrl: string | undefined;

    if (!isMock && decryptedToken && phoneNumberId) {
      try {
        const blob = new Blob([new Uint8Array(fileBuffer)], { type: resolvedMime });
        const form = new FormData();
        form.append('messaging_product', 'whatsapp');
        form.append('file', blob, safeFilename);
        form.append('type', resolvedMime);

        const response = await this.metaFetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/media`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${decryptedToken}`,
          },
          body: form,
        });

        const data = (await response.json()) as any;
        if (response.ok && data?.id) {
          mediaId = data.id as string;
          try {
            const detailRes = await this.metaFetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
              headers: { Authorization: `Bearer ${decryptedToken}` },
            });
            const detailData = (await detailRes.json()) as any;
            if (detailData?.url) {
              metaUrl = detailData.url;
            }
          } catch {
            // Non-fatal
          }
        }
      } catch (err: any) {
        console.warn('[MessagesService] Meta /media upload failed; media safely persisted in R2:', err?.message);
      }
    }

    const keyQuery = mediaKey ? `?key=${encodeURIComponent(mediaKey)}` : '';
    const proxyUrl = `/api/messages/media/${encodeURIComponent(mediaId)}${keyQuery}`;

    let signedUrl = this.generateSignedMediaToken(workspaceId, mediaId, mediaKey, 3600).url;
    if (mediaKey && this.r2StorageService && !this.r2StorageService.isMockMode()) {
      try {
        const r2Signed = await this.r2StorageService.getSignedDownloadUrl(mediaKey, {
          expiresInSeconds: 3600,
          downloadFilename: safeFilename,
          contentType: resolvedMime,
          inline: true,
        });
        if (r2Signed.url) {
          signedUrl = r2Signed.url;
        }
      } catch {
        // Fallback to HMAC-signed proxy URL
      }
    }

    return {
      mediaId,
      key: mediaKey,
      url: proxyUrl,
      signedUrl,
      metaUrl,
      filename: safeFilename,
      mimeType: resolvedMime,
      size: sizeBytes,
      storageProvider,
    };
  }

  /**
   * Compatibility wrapper for stream-based callers: reads file once, uploads to R2 + Meta, and removes temp file.
   */
  async uploadMediaStreamToMeta(
    workspaceId: string,
    filePath: string,
    filename: string,
    mimeType: string,
    _fileSize?: number,
  ): Promise<{ mediaId?: string; key?: string | null; url: string; signedUrl?: string; metaUrl?: string }> {
    const fileBuffer = await fs.promises.readFile(filePath);
    try {
      return await this.uploadMediaBuffer(workspaceId, fileBuffer, filename, mimeType);
    } finally {
      await fs.promises.unlink(filePath).catch(() => {});
    }
  }

  /**
   * Uploads binary media directly to Cloudflare R2 and Meta WhatsApp Cloud API /media endpoint.
   */
  async uploadMediaToMeta(
    workspaceId: string,
    fileBuffer: Buffer,
    filename: string,
    mimeType: string,
  ): Promise<{ mediaId?: string; key?: string | null; url: string; signedUrl?: string; metaUrl?: string }> {
    return this.uploadMediaBuffer(workspaceId, fileBuffer, filename, mimeType);
  }

  /**
   * Returns a presigned R2 URL (or HMAC-signed proxy URL) for workspace media.
   */
  async getMediaSignedUrl(
    workspaceId: string,
    mediaId: string,
    explicitKey?: string,
    expiresInSeconds = 900,
  ): Promise<{ url: string; expiresInSeconds: number; key: string | null; provider: 'r2' | 'signed_proxy' }> {
    let resolvedKey: string | null = explicitKey
      ? this.assertWorkspaceScopedMediaKey(workspaceId, explicitKey)
      : null;

    if (!resolvedKey) {
      const escapedId = mediaId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const msg = await this.messageModel
        .findOne({
          workspaceId,
          $or: [{ mediaUrl: { $regex: escapedId } }, { mediaKey: { $regex: escapedId } }],
        })
        .select('mediaKey mediaFilename mediaMimeType')
        .lean();
      if (msg?.mediaKey) {
        resolvedKey = this.assertWorkspaceScopedMediaKey(workspaceId, msg.mediaKey);
      }
    }

    if (resolvedKey && this.r2StorageService && !this.r2StorageService.isMockMode()) {
      const signed = await this.r2StorageService.getSignedDownloadUrl(resolvedKey, {
        expiresInSeconds,
        inline: true,
      });
      if (signed.url) {
        return {
          url: signed.url,
          expiresInSeconds: signed.expiresInSeconds,
          key: resolvedKey,
          provider: 'r2',
        };
      }
    }

    const tokenUrl = this.generateSignedMediaToken(workspaceId, mediaId, resolvedKey, expiresInSeconds);
    return {
      url: tokenUrl.url,
      expiresInSeconds,
      key: resolvedKey,
      provider: 'signed_proxy',
    };
  }

  /**
   * Streams workspace-scoped media from Cloudflare R2 (or caches Meta inbound media to R2 on first fetch).
   */
  async getMediaDownloadStream(
    workspaceId: string,
    mediaId: string,
    explicitKey?: string,
  ): Promise<{ stream: Readable; contentType: string; contentLength?: number }> {
    const isMock = process.env.MOCK_SERVICES === 'true';

    // 1. Direct workspace-scoped R2 key lookup
    if (explicitKey && this.r2StorageService) {
      const safeKey = this.assertWorkspaceScopedMediaKey(workspaceId, explicitKey);
      const res = await this.r2StorageService.getObjectStream(safeKey);
      return {
        stream: res.stream,
        contentType: res.contentType,
        contentLength: res.contentLength,
      };
    }

    // 2. Database message mediaKey lookup scoped strictly to workspaceId
    const escapedId = mediaId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const messageDoc = await this.messageModel
      .findOne({
        workspaceId,
        $or: [{ mediaUrl: { $regex: escapedId } }, { mediaKey: { $regex: escapedId } }],
      })
      .select('mediaKey mediaMimeType')
      .lean();

    if (messageDoc?.mediaKey && this.r2StorageService) {
      const safeKey = this.assertWorkspaceScopedMediaKey(workspaceId, messageDoc.mediaKey);
      try {
        const res = await this.r2StorageService.getObjectStream(safeKey);
        return {
          stream: res.stream,
          contentType: res.contentType || messageDoc.mediaMimeType || 'application/octet-stream',
          contentLength: res.contentLength,
        };
      } catch {
        // Fall through to Meta/mock fallback if object missing
      }
    }

    // 3. Mock mode SVG preview
    if (isMock || mediaId.startsWith('mock_')) {
      const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">
          <rect width="100%" height="100%" fill="#0f172a" rx="8"/>
          <circle cx="200" cy="100" r="36" fill="#22c55e" opacity="0.2"/>
          <path d="M190 90 L210 100 L190 110 Z" fill="#22c55e"/>
          <text x="200" y="165" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="14" font-weight="600" text-anchor="middle">
            Meta Cloud Media Preview
          </text>
          <text x="200" y="190" fill="#94a3b8" font-family="monospace" font-size="11" text-anchor="middle">
            ID: ${mediaId.slice(0, 24)}
          </text>
        </svg>
      `;
      const buf = Buffer.from(svg, 'utf8');
      return {
        stream: Readable.from(buf),
        contentType: 'image/svg+xml',
        contentLength: buf.length,
      };
    }

    // 4. Fetch from Meta Graph API using workspace WABA token (or env token) and cache into R2
    const workspace = await this.workspaceModel.findById(workspaceId);
    let token = env.META_ACCESS_TOKEN;
    if (workspace?.waba?.accessToken) {
      try {
        token = decrypt(workspace.waba.accessToken) || env.META_ACCESS_TOKEN;
      } catch {
        token = env.META_ACCESS_TOKEN;
      }
    }
    if (!token) {
      throw new NotFoundException('Media proxy unavailable: Meta access token not configured');
    }

    const metaRes = await this.metaFetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await metaRes.json()) as any;
    if (!data?.url) {
      throw new NotFoundException('Media not found on Meta Cloud servers');
    }

    const streamRes = await this.metaFetch(data.url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const contentType = streamRes.headers.get('content-type') || data.mime_type || 'application/octet-stream';
    const buffer = Buffer.from(await streamRes.arrayBuffer());

    // Cache into R2 + track quota when available
    if (this.r2StorageService && buffer.length > 0) {
      try {
        const ext = this.inferExtensionFromMime(contentType);
        const cacheKey = this.r2StorageService.buildObjectKey(workspaceId, 'media', `meta_${mediaId}${ext}`, `meta_${mediaId}`);
        let reserved = false;
        if (this.subscriptionLockService && typeof this.subscriptionLockService.reserveStorageQuota === 'function') {
          await this.subscriptionLockService.reserveStorageQuota(workspaceId, buffer.length);
          reserved = true;
        }
        try {
          const uploadRes = await this.r2StorageService.uploadObject({
            key: cacheKey,
            body: buffer,
            contentType,
            contentLength: buffer.length,
            metadata: { workspaceId, metaMediaId: mediaId },
          });
          if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.commitStorageReservation === 'function') {
            await this.subscriptionLockService.commitStorageReservation(workspaceId, buffer.length);
          }
          await this.messageModel.updateMany(
            { workspaceId, mediaUrl: { $regex: escapedId } },
            {
              $set: {
                mediaKey: cacheKey,
                mediaMimeType: contentType,
                mediaSizeBytes: buffer.length,
                mediaStorageProvider: uploadRes.provider,
              },
            },
          );
        } catch (err) {
          if (reserved && this.subscriptionLockService && typeof this.subscriptionLockService.releaseStorageReservation === 'function') {
            await this.subscriptionLockService.releaseStorageReservation(workspaceId, buffer.length).catch(() => {});
          }
          throw err;
        }
      } catch (cacheErr: any) {
        console.warn('[MessagesService] Could not cache inbound Meta media to R2:', cacheErr?.message);
      }
    }

    return {
      stream: Readable.from(buffer),
      contentType,
      contentLength: buffer.length,
    };
  }

  /**
   * Deletes a media object from R2 and decrements workspace storageUsedBytes.
   */
  async deleteMediaByKey(
    workspaceId: string,
    key: string,
  ): Promise<{ deleted: boolean; key: string; releasedBytes: number }> {
    const safeKey = this.assertWorkspaceScopedMediaKey(workspaceId, key);
    const matchingMsgs = await this.messageModel
      .find({ workspaceId, mediaKey: safeKey })
      .select('mediaSizeBytes')
      .lean();

    const sizeBytes = matchingMsgs.reduce(
      (max, m: any) => Math.max(max, Number(m?.mediaSizeBytes ?? 0)),
      0,
    );

    if (this.r2StorageService) {
      await this.r2StorageService.deleteObject(safeKey);
    }

    if (
      sizeBytes > 0 &&
      this.subscriptionLockService &&
      typeof this.subscriptionLockService.decrementStorageUsage === 'function'
    ) {
      await this.subscriptionLockService.decrementStorageUsage(workspaceId, sizeBytes);
    }

    await this.messageModel.updateMany(
      { workspaceId, mediaKey: safeKey },
      { $set: { mediaKey: null, mediaSizeBytes: 0 } },
    );

    return { deleted: true, key: safeKey, releasedBytes: sizeBytes };
  }

  async sendMediaMessage(workspaceId: string, dto: SendMediaDto): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      `message.send_${dto.type}`,
      `Outbound ${dto.type.toUpperCase()} to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, false);

        let waMessageId = '';
        const rawKey = dto.mediaKey || this.extractKeyFromMediaUrl(dto.mediaUrl);
        const resolvedMediaKey = rawKey ? this.assertWorkspaceScopedMediaKey(workspaceId, rawKey) : null;

        if (!isMock) {
          try {
            const metaUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;

            let mediaPayload: any = {};

            // 1. Extract Meta media ID from /api/messages/media/:id or direct ID
            const metaMediaMatch = dto.mediaUrl.match(/\/api\/messages\/media\/([a-zA-Z0-9_-]+)/);
            if (
              metaMediaMatch &&
              metaMediaMatch[1] &&
              !metaMediaMatch[1].startsWith('mock_') &&
              !metaMediaMatch[1].startsWith('r2_')
            ) {
              mediaPayload.id = metaMediaMatch[1];
            } else if (/^\d+$/.test(dto.mediaUrl)) {
              mediaPayload.id = dto.mediaUrl;
            } else if (resolvedMediaKey && this.r2StorageService) {
              // Upload from R2 object buffer directly to Meta /media (no local disk)
              try {
                const r2Obj = await this.r2StorageService.getObjectBuffer(resolvedMediaKey);
                const mimeType = dto.mimeType || r2Obj.contentType || this.inferMimeTypeFromExtension(dto.filename || resolvedMediaKey);
                const blob = new Blob([new Uint8Array(r2Obj.buffer)], { type: mimeType });
                const form = new FormData();
                form.append('messaging_product', 'whatsapp');
                form.append('file', blob, dto.filename || path.basename(resolvedMediaKey));
                form.append('type', mimeType);

                const uploadRes = await this.metaFetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/media`, {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${decryptedToken}` },
                  body: form,
                });
                const uploadData = (await uploadRes.json()) as any;
                if (uploadRes.ok && uploadData?.id) {
                  mediaPayload.id = uploadData.id;
                } else {
                  const signed = await this.r2StorageService.getSignedDownloadUrl(resolvedMediaKey, { expiresInSeconds: 3600 });
                  mediaPayload.link = signed.url || dto.mediaUrl;
                }
              } catch {
                mediaPayload.link = dto.mediaUrl;
              }
            } else {
              // Public external URL
              mediaPayload.link = dto.mediaUrl;
            }

            if (dto.caption && ['image', 'video', 'document'].includes(dto.type)) {
              mediaPayload.caption = dto.caption;
            }
            if (dto.type === 'document' && dto.filename) {
              mediaPayload.filename = dto.filename;
            }

            const { response, data } = await this.postMetaWithTrace(
              metaUrl,
              decryptedToken,
              {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: phone.replace('+', ''),
                type: dto.type,
                [dto.type]: mediaPayload,
              },
              `POST Meta Graph API /messages (${dto.type})`,
            );

            if (!response.ok || !data.messages?.[0]?.id) {
              const errMsg = data.error?.message || `Meta Graph API error (Code: ${data.error?.code || response.status})`;
              this.logger.warn(`Meta Cloud API outbound media transmission failed: ${errMsg}`);
              throw new BadRequestException(errMsg);
            }

            waMessageId = data.messages[0].id;
          } catch (err: any) {
            if (err instanceof BadRequestException) {
              throw err;
            }
            this.logger.error(`Outbound media dispatch error: ${err?.message || err}`);
            throw new BadRequestException(err instanceof Error ? err.message : 'Meta media dispatch failed');
          }
        } else {
          waMessageId = `wamid.mock_media_${crypto.randomBytes(16).toString('hex')}`;
        }

        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: dto.type,
          status: 'sent',
          body: dto.caption || dto.filename || `[${dto.type.toUpperCase()}]`,
          mediaUrl: dto.mediaUrl,
          mediaKey: resolvedMediaKey,
          mediaMimeType: dto.mimeType || null,
          mediaFilename: dto.filename || null,
          mediaStorageProvider: resolvedMediaKey
            ? (this.r2StorageService?.isMockMode() ? 'mock' : 'r2')
            : 'external',
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        return messageRecord;
      },
    );
  }

  async sendTemplateMessage(workspaceId: string, dto: SendTemplateDto): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      'message.send_template',
      `Outbound Template "${dto.templateName}" to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          businessAccountId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, true);

        let originalLanguageCode = dto.languageCode && dto.languageCode !== 'en' ? dto.languageCode : 'en_US';
        if (!isMock && businessAccountId) {
          const tplCacheKey = `${businessAccountId}:${dto.templateName}`;
          const cachedTpl = MessagesService.templateLanguageCache.get(tplCacheKey);
          if (cachedTpl && cachedTpl.expiresAt > Date.now()) {
            originalLanguageCode = cachedTpl.lang;
          } else {
            try {
              const tplLookupUrl = `https://graph.facebook.com/v20.0/${businessAccountId}/message_templates?name=${dto.templateName}`;
              const tplRes = await this.metaFetch(tplLookupUrl, {
                headers: { Authorization: `Bearer ${decryptedToken}` },
              });
              const tplData = (await tplRes.json()) as any;
              if (tplRes.ok && tplData.data && tplData.data.length > 0) {
                const matchedTpl = tplData.data.find((t: any) => t.name === dto.templateName);
                if (matchedTpl?.language) {
                  originalLanguageCode = matchedTpl.language;
                  if (MessagesService.templateLanguageCache.size > 1000) {
                    const oldest = MessagesService.templateLanguageCache.keys().next().value;
                    if (oldest) MessagesService.templateLanguageCache.delete(oldest);
                  }
                  MessagesService.templateLanguageCache.set(tplCacheKey, {
                    lang: originalLanguageCode,
                    expiresAt: Date.now() + 10 * 60 * 1000,
                  });
                }
              }
            } catch (err: any) {
              this.logger.warn(`Unable to fetch template language details from Meta: ${err?.message || err}`);
            }
          }
        }

        let waMessageId = '';

        if (!isMock) {
          try {
            const metaUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;

            const templatePayload: any = {
              name: dto.templateName,
              language: {
                code: originalLanguageCode,
              },
            };
            if (dto.components && dto.components.length > 0) {
              templatePayload.components = dto.components;
            }
            const { response, data } = await this.postMetaWithTrace(
              metaUrl,
              decryptedToken,
              {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: phone.replace('+', ''),
                type: 'template',
                template: templatePayload,
              },
              `POST Meta Graph API /messages (Template: ${dto.templateName})`,
            );

            if (!response.ok || !data.messages?.[0]?.id) {
              const errMsg = data.error?.message || `Meta Graph API error (Code: ${data.error?.code || response.status})`;
              this.logger.warn(`Meta Cloud API outbound template dispatch failed: ${errMsg}`);
              throw new BadRequestException(errMsg);
            }

            waMessageId = data.messages[0].id;
          } catch (err: any) {
            if (err instanceof BadRequestException) {
              throw err;
            }
            this.logger.error(`Template dispatch error: ${err?.message || err}`);
            throw new BadRequestException(err instanceof Error ? err.message : 'Meta template dispatch failed');
          }
        } else {
          waMessageId = `wamid.mock_template_${crypto.randomBytes(16).toString('hex')}`;
        }

        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: 'template',
          status: 'sent',
          body: dto.renderedBody || `[Template: ${dto.templateName}]`,
          mediaUrl: dto.mediaUrl || null,
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        return messageRecord;
      },
    );
  }

  /**
   * Sends an interactive WhatsApp Flow message inside the 24-hour customer service window:
   * POST /{PHONE_NUMBER_ID}/messages with type: "interactive" and interactive.type: "flow".
   */
  async sendInteractiveFlowMessage(
    workspaceId: string,
    dto: SendInteractiveFlowParams,
  ): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      'message.send_interactive_flow',
      `Outbound WhatsApp Flow to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, false);

        let waMessageId = '';
        const ctaText = (dto.ctaText || 'Open Form').trim();
        const flowAction = dto.flowAction || 'navigate';

        const parameters: Record<string, any> = {
          flow_message_version: '3',
          flow_token: dto.flowToken,
          flow_id: dto.flowId,
          flow_cta: ctaText,
          flow_action: flowAction,
        };

        if (dto.draftMode) {
          parameters.mode = 'draft';
        }

        if (flowAction === 'navigate' && (dto.initialScreen || dto.initialData)) {
          parameters.flow_action_payload = {
            ...(dto.initialScreen ? { screen: dto.initialScreen } : {}),
            ...(dto.initialData && Object.keys(dto.initialData).length > 0 ? { data: dto.initialData } : {}),
          };
        }

        const interactivePayload: Record<string, any> = {
          type: 'flow',
          body: { text: dto.bodyText },
          action: {
            name: 'flow',
            parameters,
          },
        };

        if (dto.headerText?.trim()) {
          interactivePayload.header = { type: 'text', text: dto.headerText.trim() };
        }
        if (dto.footerText?.trim()) {
          interactivePayload.footer = { text: dto.footerText.trim() };
        }

        if (!isMock) {
          try {
            const version = process.env.META_API_VERSION || 'v20.0';
            const metaUrl = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;

            const { response, data } = await this.postMetaWithTrace(
              metaUrl,
              decryptedToken,
              {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: phone.replace('+', ''),
                type: 'interactive',
                interactive: interactivePayload,
              },
              'POST Meta Graph API /messages (Interactive Flow)',
            );

            if (!response.ok || !data.messages?.[0]?.id) {
              const errMsg = data.error?.message || `Meta Graph API error (Code: ${data.error?.code || response.status})`;
              throw new BadRequestException(errMsg);
            }

            waMessageId = data.messages[0].id;
          } catch (err: any) {
            if (err instanceof BadRequestException) {
              throw err;
            }
            throw new BadRequestException(err instanceof Error ? err.message : 'Meta interactive flow dispatch failed');
          }
        } else {
          waMessageId = `wamid.mock_flow_${crypto.randomBytes(16).toString('hex')}`;
        }

        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: 'interactive',
          status: 'sent',
          body: `${dto.bodyText}\n[WhatsApp Flow: ${ctaText}]`,
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        return messageRecord;
      },
    );
  }

  /**
   * Sends a WhatsApp Interactive Reply Buttons message (up to 3 quick-reply buttons).
   */
  async sendInteractiveButtonsMessage(
    workspaceId: string,
    dto: SendInteractiveButtonsParams,
  ): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      'message.send_interactive_buttons',
      `Outbound Interactive Buttons to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, false);

        const normalizedButtons = (dto.buttons || []).slice(0, 3).map((b, idx) => ({
          type: 'reply',
          reply: {
            id: (b.id || `btn_${idx + 1}`).slice(0, 256),
            title: (b.title || `Option ${idx + 1}`).trim().slice(0, 20),
          },
        }));

        const interactivePayload: Record<string, any> = {
          type: 'button',
          body: { text: dto.bodyText.slice(0, 1024) },
          action: { buttons: normalizedButtons },
        };
        if (dto.headerText?.trim()) {
          interactivePayload.header = { type: 'text', text: dto.headerText.trim().slice(0, 60) };
        }
        if (dto.footerText?.trim()) {
          interactivePayload.footer = { text: dto.footerText.trim().slice(0, 60) };
        }

        let waMessageId = '';
        if (!isMock) {
          const version = process.env.META_API_VERSION || 'v20.0';
          const metaUrl = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
          const { response, data } = await this.postMetaWithTrace(
            metaUrl,
            decryptedToken,
            {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: phone.replace('+', ''),
              type: 'interactive',
              interactive: interactivePayload,
            },
            'POST Meta Graph API /messages (Interactive Buttons)',
          );
          if (!response.ok || !data.messages?.[0]?.id) {
            throw new BadRequestException(
              data.error?.message || `Meta interactive buttons error (${response.status})`,
            );
          }
          waMessageId = data.messages[0].id;
        } else {
          waMessageId = `wamid.mock_btns_${crypto.randomBytes(12).toString('hex')}`;
        }

        const summaryLabels = normalizedButtons.map((b) => `[${b.reply.title}]`).join(' ');
        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: 'interactive',
          status: 'sent',
          body: `${dto.bodyText}\n${summaryLabels}`,
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        return messageRecord;
      },
    );
  }

  /**
   * Sends a WhatsApp Interactive List Menu message (up to 10 total rows across sections).
   */
  async sendInteractiveListMessage(
    workspaceId: string,
    dto: SendInteractiveListParams,
  ): Promise<MessageDocument> {
    return this.runOutboundWithTrace(
      workspaceId,
      'message.send_interactive_list',
      `Outbound Interactive List to ${dto.to}`,
      dto.to,
      dto,
      async () => {
        const {
          phoneNumberId,
          decryptedToken,
          phone,
          contact,
          conversation,
          isMock,
        } = await this.prepareOutboundContext(workspaceId, dto.to, false);

        const normalizedSections = (dto.sections || []).slice(0, 10).map((sec, sIdx) => ({
          title: (sec.title || `Options ${sIdx + 1}`).trim().slice(0, 24),
          rows: (sec.rows || []).slice(0, 10).map((r, rIdx) => ({
            id: (r.id || `row_${sIdx}_${rIdx}`).slice(0, 200),
            title: (r.title || `Item ${rIdx + 1}`).trim().slice(0, 24),
            ...(r.description?.trim() ? { description: r.description.trim().slice(0, 72) } : {}),
          })),
        }));

        const interactivePayload: Record<string, any> = {
          type: 'list',
          body: { text: dto.bodyText.slice(0, 1024) },
          action: {
            button: (dto.buttonText || 'View Options').trim().slice(0, 20),
            sections: normalizedSections,
          },
        };
        if (dto.headerText?.trim()) {
          interactivePayload.header = { type: 'text', text: dto.headerText.trim().slice(0, 60) };
        }
        if (dto.footerText?.trim()) {
          interactivePayload.footer = { text: dto.footerText.trim().slice(0, 60) };
        }

        let waMessageId = '';
        if (!isMock) {
          const version = process.env.META_API_VERSION || 'v20.0';
          const metaUrl = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
          const { response, data } = await this.postMetaWithTrace(
            metaUrl,
            decryptedToken,
            {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: phone.replace('+', ''),
              type: 'interactive',
              interactive: interactivePayload,
            },
            'POST Meta Graph API /messages (Interactive List)',
          );
          if (!response.ok || !data.messages?.[0]?.id) {
            throw new BadRequestException(
              data.error?.message || `Meta interactive list error (${response.status})`,
            );
          }
          waMessageId = data.messages[0].id;
        } else {
          waMessageId = `wamid.mock_list_${crypto.randomBytes(12).toString('hex')}`;
        }

        const rowSummary = normalizedSections
          .flatMap((s) => s.rows.map((r) => `• ${r.title}`))
          .join('\n');
        const messageRecord = await this.messageModel.create({
          workspaceId,
          conversationId: conversation._id.toString(),
          waMessageId,
          direction: 'outbound',
          type: 'interactive',
          status: 'sent',
          body: `${dto.bodyText}\n${rowSummary}`,
        });

        this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
          message: messageRecord,
          contact,
          conversation,
        });

        return messageRecord;
      },
    );
  }

  async getConversations(workspaceId: string): Promise<any[]> {
    // 1. Fetch conversations for workspace sorted by lastMessageAt desc (limit 150 for responsiveness)
    const conversations = await this.conversationModel
      .find({ workspaceId })
      .sort({ lastMessageAt: -1 })
      .limit(150)
      .lean();

    if (!conversations || conversations.length === 0) {
      return [];
    }

    // 2. High-Performance Batched Hydration: Fetch all contacts and last messages in single batched lookups (Eliminates N+1 query loop)
    const contactIds = Array.from(
      new Set(conversations.map((c) => c.contactId?.toString()).filter(Boolean)),
    );
    const convIds = conversations.map((c) => c._id.toString());

    const [contacts, lastMessages] = await Promise.all([
      this.contactModel.find({ _id: { $in: contactIds } }).lean(),
      this.messageModel.aggregate([
        { $match: { workspaceId, conversationId: { $in: convIds } } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: '$conversationId',
            body: { $first: '$body' },
            type: { $first: '$type' },
            createdAt: { $first: '$createdAt' },
          },
        },
      ]),
    ]);

    const contactMap = new Map(contacts.map((c) => [c._id.toString(), c]));
    const messageMap = new Map(lastMessages.map((m) => [m._id.toString(), m]));

    return conversations.map((conv) => {
      const contact = conv.contactId ? contactMap.get(conv.contactId.toString()) : null;
      const lastMessage = messageMap.get(conv._id.toString());

      return {
        _id: conv._id.toString(),
        contactId: conv.contactId?.toString(),
        contactName: contact?.name || 'WhatsApp User',
        phone: contact?.phone || '',
        sentiment: conv.sentiment || 'neutral',
        lastMessageAt: conv.lastMessageAt,
        lastMessageText: lastMessage?.body || '',
        isHumanTakeover: conv.isHumanTakeover || false,
        status: conv.status || 'open',
        assignedTo: conv.assignedTo ? conv.assignedTo.toString() : null,
        lastInboundAt: conv.lastInboundAt || null,
        windowExpiresAt: conv.windowExpiresAt || null,
      };
    });
  }

  async getMessageHistory(
    workspaceId: string,
    conversationId: string,
    limit = 20,
    before?: string,
  ): Promise<MessageDocument[]> {
    // Verify conversation belongs to workspace
    const conv = await this.conversationModel.findOne({ _id: conversationId, workspaceId });
    if (!conv) {
      throw new NotFoundException('Conversation not found in this workspace');
    }

    const query: any = { workspaceId, conversationId };
    if (before) {
      const beforeDate = new Date(before);
      if (!isNaN(beforeDate.getTime())) {
        query.createdAt = { $lt: beforeDate };
      }
    }

    const messages = await this.messageModel
      .find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();

    return messages.reverse();
  }

  /**
   * Toggle AI auto-reply (Pause / Resume AI) for a conversation
   */
  async toggleAi(workspaceId: string, conversationId: string): Promise<{ isHumanTakeover: boolean }> {
    const conv = await this.conversationModel.findOne({ _id: conversationId, workspaceId });
    if (!conv) {
      throw new NotFoundException('Conversation not found in this workspace');
    }

    conv.isHumanTakeover = !conv.isHumanTakeover;
    await conv.save();

    this.socketGateway.emitToWorkspace(workspaceId, 'conversation.ai_toggled', {
      conversationId: conv._id.toString(),
      isHumanTakeover: conv.isHumanTakeover,
    });

    return { isHumanTakeover: conv.isHumanTakeover };
  }

  /**
   * Assign conversation to a staff user
   */
  async assignConversation(workspaceId: string, conversationId: string, staffId: string | null): Promise<ConversationDocument> {
    const conv = await this.conversationModel.findOne({ _id: conversationId, workspaceId });
    if (!conv) {
      throw new NotFoundException('Conversation not found in this workspace');
    }

    conv.assignedTo = staffId;
    await conv.save();

    this.socketGateway.emitToWorkspace(workspaceId, 'conversation.assigned', {
      conversationId: conv._id.toString(),
      assignedTo: staffId,
    });

    return conv;
  }

  /**
   * Update conversation status (open / pending / resolved)
   */
  async updateConversationStatus(workspaceId: string, conversationId: string, status: string): Promise<ConversationDocument> {
    const conv = await this.conversationModel.findOne({ _id: conversationId, workspaceId });
    if (!conv) {
      throw new NotFoundException('Conversation not found in this workspace');
    }

    conv.status = status;
    await conv.save();

    this.socketGateway.emitToWorkspace(workspaceId, 'conversation.status_updated', {
      conversationId: conv._id.toString(),
      status,
    });

    return conv;
  }

  private normalizePhoneE164(raw: string): string {
    const cleaned = String(raw || '').replace(/[\s\-()]/g, '');
    if (!cleaned) return '';
    return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  }

  /**
   * Converts a saved Visual Flow (ReactFlow nodes & edges) into a multi-step CampaignFlow
   * so visual flows (including api_call / http_request nodes) can run seamlessly inside campaigns.
   */
  convertVisualFlowToCampaignFlow(
    flowDoc: FlowDocument | any,
    fallbackTemplateName?: string,
  ): {
    flow: ICampaignFlow;
    targetWebhookIds: string[];
    externalWebhookUrls: string[];
  } {
    const nodes: any[] = Array.isArray(flowDoc?.nodes) ? flowDoc.nodes : [];
    const edges: any[] = Array.isArray(flowDoc?.edges) ? flowDoc.edges : [];

    const nodeMap = new Map<string, any>(nodes.map((n) => [n.id, n]));
    const edgesBySource = new Map<string, any[]>();
    for (const edge of edges) {
      const list = edgesBySource.get(edge.source) || [];
      list.push(edge);
      edgesBySource.set(edge.source, list);
    }

    const collectedWebhookIds = new Set<string>(
      Array.isArray(flowDoc?.targetWebhookIds) ? flowDoc.targetWebhookIds : [],
    );
    const collectedWebhookUrls = new Set<string>(
      Array.isArray(flowDoc?.externalWebhookUrls) ? flowDoc.externalWebhookUrls : [],
    );
    for (const n of nodes) {
      if (n.type === 'webhook_dispatch' || n.data?.actionType === 'dispatch_webhook') {
        if (Array.isArray(n.data?.targetWebhookIds)) {
          n.data.targetWebhookIds.forEach((id: string) => id && collectedWebhookIds.add(id));
        }
        if (Array.isArray(n.data?.externalWebhookUrls)) {
          n.data.externalWebhookUrls.forEach((u: string) => u && collectedWebhookUrls.add(u));
        }
      }
    }

    const stepsMap = new Map<string, IFlowStep>();
    const stepOrder: string[] = [];

    const buildApiCallFromNode = (node: any) => ({
      enabled: true,
      method: node.data?.method || 'GET',
      url: node.data?.url || '',
      authType: node.data?.authType || 'none',
      authToken: node.data?.authToken,
      apiKeyHeader: node.data?.apiKeyHeader,
      apiKeyValue: node.data?.apiKeyValue,
      basicUsername: node.data?.basicUsername,
      basicPassword: node.data?.basicPassword,
      headers: node.data?.headers,
      queryParams: node.data?.queryParams,
      body: node.data?.body,
      responseMapping: node.data?.responseMapping || node.data?.responseMappings,
      responseMappings: node.data?.responseMappings || node.data?.responseMapping,
      saveResponseAs: node.data?.saveResponseAs,
      timeoutMs: node.data?.timeoutMs,
    });

    const resolveTargetStepId = (
      nodeId: string,
      pendingApiCall: any,
      visited: Set<string>,
    ): { stepId: string | null; actionTag?: string } => {
      if (!nodeId || visited.has(nodeId)) return { stepId: null };
      const node = nodeMap.get(nodeId);
      if (!node) return { stepId: null };

      const nextVisited = new Set(visited);
      nextVisited.add(nodeId);

      if (node.type === 'send_message' || node.type === 'ai_respond') {
        ensureStep(node, pendingApiCall, nextVisited);
        return { stepId: node.id };
      }

      if (node.type === 'api_call' || node.type === 'http_request') {
        const apiCfg = buildApiCallFromNode(node);
        const out = edgesBySource.get(node.id) || [];
        if (out.length === 0) {
          // Standalone API call node with no downstream message node
          if (!stepsMap.has(node.id)) {
            stepsMap.set(node.id, {
              id: node.id,
              title: node.data?.label || 'API Operation',
              templateName: fallbackTemplateName || '',
              messageType: fallbackTemplateName ? 'template' : 'text',
              messageText: '',
              languageCode: 'en_US',
              apiCall: apiCfg,
              transitions: [],
            });
            stepOrder.push(node.id);
          }
          return { stepId: node.id };
        }
        return resolveTargetStepId(out[0].target, apiCfg, nextVisited);
      }

      if (node.type === 'action') {
        const tag = node.data?.tagName || node.data?.leadStatus || undefined;
        const out = edgesBySource.get(node.id) || [];
        if (out.length > 0) {
          const downstream = resolveTargetStepId(out[0].target, pendingApiCall, nextVisited);
          return { stepId: downstream.stepId, actionTag: tag || downstream.actionTag };
        }
        return { stepId: null, actionTag: tag };
      }

      const out = edgesBySource.get(node.id) || [];
      for (const e of out) {
        const res = resolveTargetStepId(e.target, pendingApiCall, nextVisited);
        if (res.stepId) return res;
      }
      return { stepId: null };
    };

    const ensureStep = (node: any, pendingApiCall: any, visited: Set<string>) => {
      if (stepsMap.has(node.id)) {
        if (pendingApiCall && !stepsMap.get(node.id)!.apiCall) {
          stepsMap.get(node.id)!.apiCall = pendingApiCall;
        }
        return;
      }

      const tplName = node.data?.templateName || node.data?.templateId || fallbackTemplateName || '';
      const msgText = node.data?.messageText || node.data?.systemPrompt || '';
      const step: IFlowStep = {
        id: node.id,
        title: node.data?.label || 'Flow Step',
        templateName: tplName,
        messageType: tplName ? 'template' : 'text',
        messageText: msgText,
        languageCode: node.data?.languageCode || 'en_US',
        variableMappings: node.data?.variableMappings || {},
        ...(pendingApiCall ? { apiCall: pendingApiCall } : {}),
        transitions: [],
      };
      stepsMap.set(node.id, step);
      stepOrder.push(node.id);

      const outEdges = edgesBySource.get(node.id) || [];
      const transitions: IFlowTransition[] = [];

      for (const edge of outEdges) {
        const targetNode = nodeMap.get(edge.target);
        if (!targetNode) continue;

        if (targetNode.type === 'condition') {
          const condEdges = edgesBySource.get(targetNode.id) || [];
          const condVal = targetNode.data?.value || '';
          for (const ce of condEdges) {
            const resolved = resolveTargetStepId(ce.target, undefined, new Set([...visited, targetNode.id]));
            const labelLower = String(ce.label || '').toLowerCase().trim();
            const isTrueBranch = /^(true|yes|match|matched|positive|pass)/.test(labelLower);
            transitions.push({
              id: ce.id || `trans_${node.id}_${ce.target}`,
              conditionType: isTrueBranch && condVal ? 'keyword_contains' : (ce.label ? 'keyword_contains' : 'any_reply'),
              matchValue: isTrueBranch && condVal ? condVal : (ce.label || ''),
              nextStepId: resolved.stepId,
              actionTag: resolved.actionTag,
            });
          }
        } else {
          const resolved = resolveTargetStepId(edge.target, undefined, visited);
          transitions.push({
            id: edge.id || `trans_${node.id}_${edge.target}`,
            conditionType: edge.label ? 'keyword_contains' : 'any_reply',
            matchValue: edge.label || '',
            nextStepId: resolved.stepId,
            actionTag: resolved.actionTag,
          });
        }
      }

      step.transitions = transitions;
    };

    const triggerNode = nodes.find((n) => n.type === 'trigger') || nodes[0];
    if (triggerNode) {
      resolveTargetStepId(triggerNode.id, undefined, new Set<string>());
    }

    // Ensure any unvisited send_message / api_call nodes are also included
    for (const n of nodes) {
      if ((n.type === 'send_message' || n.type === 'ai_respond') && !stepsMap.has(n.id)) {
        ensureStep(n, undefined, new Set([n.id]));
      }
    }

    const steps = stepOrder.map((id) => stepsMap.get(id)!).filter(Boolean);
    if (steps.length === 0) {
      steps.push({
        id: 'step_visual_1',
        title: flowDoc?.name || 'Visual Flow Step',
        templateName: fallbackTemplateName || '',
        messageType: fallbackTemplateName ? 'template' : 'text',
        messageText: `Workflow "${flowDoc?.name || 'Automation'}" initiated.`,
        languageCode: 'en_US',
        transitions: [],
      });
    }

    return {
      flow: {
        startStepId: steps[0].id,
        steps,
        timeoutHours: 24,
        sourceFlowId: flowDoc?._id ? String(flowDoc._id) : undefined,
        targetWebhookIds: Array.from(collectedWebhookIds),
        externalWebhookUrls: Array.from(collectedWebhookUrls),
      },
      targetWebhookIds: Array.from(collectedWebhookIds),
      externalWebhookUrls: Array.from(collectedWebhookUrls),
    };
  }

  async launchCampaign(
    workspaceId: string,
    payload: LaunchCampaignDto,
    authContext?: { triggeredBy?: 'dashboard' | 'api_key'; apiKeyId?: string | null },
  ): Promise<{
    campaignId: string;
    status: string;
    totalTargeted: number;
    campaignMode: string;
    flowId?: string | null;
    whatsappFlowId?: string | null;
    whatsappFlowDispatchType?: 'interactive' | 'template';
  }> {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.BROADCASTING);
    }

    // 1. Resolve contactIds from explicit IDs (strictly scoped to workspaceId), recipientPhones, or recipients[]
    const contactIdSet = new Set<string>();
    const candidateContactIds = Array.isArray(payload.contactIds)
      ? payload.contactIds.filter((id) => Boolean(id) && Types.ObjectId.isValid(id))
      : [];
    if (candidateContactIds.length > 0) {
      const findRes = this.contactModel.find({
        _id: { $in: candidateContactIds },
        workspaceId,
      });
      const ownedContacts = await (typeof (findRes as any)?.select === 'function'
        ? (findRes as any).select('_id').lean()
        : findRes);
      for (const c of ownedContacts || []) {
        if (c?._id) contactIdSet.add(String(c._id));
      }
    }
    const recipientVariables: Record<string, Record<string, any>> = {};

    const recipientInputs: Array<{ phone: string; name?: string; variables?: Record<string, any> }> = [];
    if (Array.isArray(payload.recipientPhones)) {
      for (const p of payload.recipientPhones) {
        if (p) recipientInputs.push({ phone: p });
      }
    }
    if (Array.isArray(payload.recipients)) {
      for (const r of payload.recipients) {
        if (r?.phone) recipientInputs.push(r);
      }
    }

    for (const rec of recipientInputs) {
      const phone = this.normalizePhoneE164(rec.phone);
      if (!phone) continue;
      let contact = await this.contactModel.findOne({ workspaceId, phone });
      if (!contact) {
        contact = await this.contactModel.create({
          workspaceId,
          phone,
          name: rec.name || 'WhatsApp User',
          consentGiven: true,
        });
      }
      const cid = contact._id.toString();
      contactIdSet.add(cid);
      if (rec.variables && typeof rec.variables === 'object') {
        recipientVariables[cid] = rec.variables;
        recipientVariables[phone.replace(/[\s+\-()]/g, '')] = rec.variables;
      }
    }

    const resolvedContactIds = Array.from(contactIdSet);
    if (resolvedContactIds.length === 0) {
      throw new BadRequestException('At least one contactId, recipientPhone, or recipient is required to launch a campaign');
    }

    // 2. Resolve Visual Flow (flowId) or WhatsApp Flow Form (whatsappFlowId) if provided
    let resolvedFlow = payload.flow || null;
    let resolvedFlowId: string | null = payload.flowId || null;
    let resolvedWhatsappFlowId: string | null = payload.whatsappFlowId || null;
    let resolvedCampaignMode =
      payload.campaignMode ||
      (resolvedWhatsappFlowId
        ? 'whatsapp_flow'
        : resolvedFlowId || resolvedFlow
          ? 'conversational_flow'
          : 'broadcast');

    const targetWebhookIdSet = new Set<string>(
      Array.isArray(payload.targetWebhookIds) ? payload.targetWebhookIds.filter(Boolean) : [],
    );
    const externalWebhookUrlSet = new Set<string>(
      Array.isArray(payload.externalWebhookUrls) ? payload.externalWebhookUrls.filter(Boolean) : [],
    );
    if (Array.isArray(payload.webhookTargets)) {
      for (const wt of payload.webhookTargets) {
        if (wt?.id) targetWebhookIdSet.add(wt.id);
        if (wt?.url) externalWebhookUrlSet.add(wt.url);
      }
    }

    let whatsappFlowDoc: WhatsappFlowDocument | null = null;
    if (resolvedWhatsappFlowId) {
      if (this.whatsappFlowModel) {
        whatsappFlowDoc = await this.whatsappFlowModel.findOne({
          _id: resolvedWhatsappFlowId,
          workspaceId,
        });
        if (!whatsappFlowDoc) {
          throw new NotFoundException(
            `WhatsApp Flow '${resolvedWhatsappFlowId}' not found in this workspace`,
          );
        }
      }
    }

    if (resolvedCampaignMode === 'whatsapp_flow' && !resolvedWhatsappFlowId) {
      throw new BadRequestException(
        'whatsappFlowId is required for whatsapp_flow campaigns',
      );
    }

    const flowConfigTemplateName =
      payload.whatsappFlowConfig?.templateName?.trim() ||
      payload.templateName?.trim() ||
      '';
    const resolvedWhatsappFlowDispatchType: 'interactive' | 'template' =
      payload.whatsappFlowDispatchType ||
      (flowConfigTemplateName ? 'template' : 'interactive');

    if (
      resolvedCampaignMode === 'whatsapp_flow' &&
      resolvedWhatsappFlowDispatchType === 'template' &&
      !flowConfigTemplateName
    ) {
      throw new BadRequestException(
        'templateName (in payload or whatsappFlowConfig) is required when whatsappFlowDispatchType is template',
      );
    }

    const resolvedWhatsappFlowConfig =
      resolvedWhatsappFlowId &&
      (payload.whatsappFlowConfig || flowConfigTemplateName || payload.languageCode)
        ? {
            ...(payload.whatsappFlowConfig || {}),
            ...(flowConfigTemplateName ? { templateName: flowConfigTemplateName } : {}),
            ...(payload.languageCode && !payload.whatsappFlowConfig?.languageCode
              ? { languageCode: payload.languageCode }
              : {}),
          }
        : payload.whatsappFlowConfig || null;

    if (resolvedFlowId) {
      if (!this.flowModel) {
        throw new BadRequestException('Flow lookup is unavailable');
      }
      const flowDoc = await this.flowModel.findOne({ _id: resolvedFlowId, workspaceId });
      if (!flowDoc) {
        throw new NotFoundException(`Visual flow '${resolvedFlowId}' not found in this workspace`);
      }
      if (!resolvedFlow) {
        const converted = this.convertVisualFlowToCampaignFlow(flowDoc, payload.templateName);
        resolvedFlow = converted.flow;
        converted.targetWebhookIds.forEach((id) => targetWebhookIdSet.add(id));
        converted.externalWebhookUrls.forEach((u) => externalWebhookUrlSet.add(u));
      }
    }

    const resolvedTemplateName =
      payload.templateName ||
      payload.whatsappFlowConfig?.templateName ||
      resolvedFlow?.steps?.[0]?.templateName ||
      (resolvedWhatsappFlowId ? whatsappFlowDoc?.name || 'whatsapp_flow' : '') ||
      (resolvedFlow || resolvedFlowId ? 'visual_flow' : '');

    if (
      resolvedCampaignMode !== 'conversational_flow' &&
      resolvedCampaignMode !== 'whatsapp_flow' &&
      !resolvedTemplateName
    ) {
      throw new BadRequestException('templateName is required for broadcast campaigns');
    }
    if (resolvedCampaignMode === 'conversational_flow' && !resolvedFlow && !resolvedFlowId) {
      throw new BadRequestException('Either flow or flowId is required for conversational_flow campaigns');
    }

    const targetWebhookIds = Array.from(targetWebhookIdSet);
    const externalWebhookUrls = Array.from(externalWebhookUrlSet);

    const scheduledDate = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
    const isScheduledFuture = scheduledDate && !isNaN(scheduledDate.getTime()) && scheduledDate.getTime() > Date.now();
    const initialStatus = isScheduledFuture ? 'scheduled' : 'processing';

    let campaignId = `camp_${Date.now()}`;
    if (this.campaignModel) {
      try {
        const createdCampaign = await this.campaignModel.create({
          workspaceId,
          name: payload.name || `Campaign ${new Date().toLocaleDateString()}`,
          templateName: resolvedTemplateName,
          campaignMode: resolvedCampaignMode,
          languageCode: payload.languageCode || 'en_US',
          contactIds: resolvedContactIds,
          flowId: resolvedFlowId,
          flow: resolvedFlow,
          whatsappFlowId: resolvedWhatsappFlowId,
          ...(resolvedWhatsappFlowId
            ? { whatsappFlowDispatchType: resolvedWhatsappFlowDispatchType }
            : {}),
          whatsappFlowConfig: resolvedWhatsappFlowConfig,
          templateParameters: payload.templateParameters || null,
          externalContext: payload.externalContext || {},
          targetWebhookIds,
          externalWebhookUrls,
          webhookTargets: payload.webhookTargets || [],
          triggeredBy: authContext?.triggeredBy || 'dashboard',
          apiKeyId: authContext?.apiKeyId || null,
          totalTargeted: resolvedContactIds.length,
          status: initialStatus,
          ...(isScheduledFuture && scheduledDate ? { scheduledAt: scheduledDate } : {}),
          ...(isScheduledFuture ? {} : { startedAt: new Date() }),
          metadata: payload.metadata || {},
        });
        campaignId = createdCampaign._id.toString();
      } catch (err: any) {
        console.warn('[MessagesService] Could not persist Campaign record in DB, falling back to ephemeral ID:', err.message);
      }
    }

    const delayMs = isScheduledFuture ? Math.max(0, scheduledDate!.getTime() - Date.now()) : undefined;

    await this.queueService.addJob(
      QueueName.CAMPAIGN,
      'execute-campaign',
      {
        campaignId,
        workspaceId,
        name: payload.name,
        templateName: resolvedTemplateName,
        contactIds: resolvedContactIds,
        languageCode: payload.languageCode || 'en',
        campaignMode: resolvedCampaignMode,
        flowId: resolvedFlowId,
        flow: resolvedFlow,
        whatsappFlowId: resolvedWhatsappFlowId,
        ...(resolvedWhatsappFlowId
          ? { whatsappFlowDispatchType: resolvedWhatsappFlowDispatchType }
          : {}),
        whatsappFlowConfig: resolvedWhatsappFlowConfig,
        templateParameters: payload.templateParameters,
        externalContext: payload.externalContext || {},
        recipientVariables,
        targetWebhookIds,
        externalWebhookUrls,
        webhookTargets: payload.webhookTargets || [],
      },
      undefined,
      delayMs ? { delay: delayMs } : undefined,
    );

    return {
      campaignId,
      status: initialStatus,
      totalTargeted: resolvedContactIds.length,
      campaignMode: resolvedCampaignMode,
      flowId: resolvedFlowId,
      whatsappFlowId: resolvedWhatsappFlowId,
      ...(resolvedWhatsappFlowId
        ? { whatsappFlowDispatchType: resolvedWhatsappFlowDispatchType }
        : {}),
    };
  }

  /**
   * Cancels an existing campaign: marks status='cancelled', removes pending/delayed
   * BullMQ jobs, and cancels any active multi-step CampaignFlowSession records.
   */
  async cancelCampaign(
    workspaceId: string,
    campaignId: string,
  ): Promise<{ campaign: any; cancelledSessionsCount: number; removedQueuedJobs: number }> {
    if (!this.campaignModel) {
      throw new NotFoundException('Campaign store unavailable');
    }

    const campaign = await this.campaignModel.findOne({ _id: campaignId, workspaceId });
    if (!campaign) {
      throw new NotFoundException('Campaign not found in this workspace');
    }

    campaign.status = 'cancelled';
    campaign.completedAt = new Date();
    await campaign.save();

    let removedQueuedJobs = 0;
    try {
      const queue: any = this.queueService?.getQueue?.(QueueName.CAMPAIGN);
      if (queue && typeof queue.getJobs === 'function') {
        const queuedJobs = await queue.getJobs(['waiting', 'delayed', 'paused']);
        for (const job of queuedJobs || []) {
          if (String(job?.data?.campaignId || '') === String(campaignId)) {
            await job.remove().catch(() => {});
            removedQueuedJobs++;
          }
        }
      }
    } catch (err: any) {
      console.warn(`[MessagesService] Queue job cleanup warning during cancelCampaign: ${err?.message}`);
    }

    let cancelledSessionsCount = 0;
    if (this.campaignFlowSessionModel && typeof this.campaignFlowSessionModel.updateMany === 'function') {
      const res = await this.campaignFlowSessionModel.updateMany(
        { workspaceId, campaignId: String(campaignId), status: 'active' },
        { $set: { status: 'cancelled', lastActivityAt: new Date() } },
      );
      cancelledSessionsCount = Number((res as any)?.modifiedCount ?? (res as any)?.nModified ?? 0);
    }

    this.socketGateway.emitToWorkspace(workspaceId, 'campaign:status', {
      campaignId: String(campaignId),
      status: 'cancelled',
      cancelledSessionsCount,
      removedQueuedJobs,
    });

    return {
      campaign,
      cancelledSessionsCount,
      removedQueuedJobs,
    };
  }

  private async getWhatsappFlowMetricsForCampaigns(
    workspaceId: string,
    campaignIds: string[],
  ): Promise<
    Map<
      string,
      {
        dispatched: number;
        sent: number;
        submitted: number;
        expired: number;
        submissionsCount: number;
      }
    >
  > {
    const metricsMap = new Map<
      string,
      { dispatched: number; sent: number; submitted: number; expired: number; submissionsCount: number }
    >();
    if (campaignIds.length === 0) return metricsMap;

    const ensureEntry = (cid: string) => {
      let entry = metricsMap.get(cid);
      if (!entry) {
        entry = { dispatched: 0, sent: 0, submitted: 0, expired: 0, submissionsCount: 0 };
        metricsMap.set(cid, entry);
      }
      return entry;
    };

    if (this.whatsappFlowDispatchModel) {
      const dispatches = await this.whatsappFlowDispatchModel
        .find({ workspaceId, campaignId: { $in: campaignIds } })
        .select('campaignId status')
        .lean();
      for (const d of dispatches || []) {
        if (!d.campaignId) continue;
        const entry = ensureEntry(String(d.campaignId));
        entry.dispatched++;
        if (d.status === 'submitted') entry.submitted++;
        else if (d.status === 'expired') entry.expired++;
        else entry.sent++;
      }
    }

    if (this.whatsappFlowSubmissionModel) {
      const submissions = await this.whatsappFlowSubmissionModel
        .find({ workspaceId, campaignId: { $in: campaignIds } })
        .select('campaignId')
        .lean();
      for (const s of submissions || []) {
        if (!s.campaignId) continue;
        const entry = ensureEntry(String(s.campaignId));
        entry.submissionsCount++;
      }
    }

    return metricsMap;
  }

  async listCampaigns(
    workspaceId: string,
    filters: {
      status?: string;
      campaignMode?: string;
      flowId?: string;
      whatsappFlowId?: string;
      limit?: number;
      page?: number;
    } = {},
  ): Promise<{ campaigns: any[]; total: number; page: number; limit: number }> {
    if (!this.campaignModel) {
      return { campaigns: [], total: 0, page: 1, limit: 20 };
    }
    const query: Record<string, any> = { workspaceId };
    if (filters.status) query.status = filters.status;
    if (filters.campaignMode) query.campaignMode = filters.campaignMode;
    if (filters.flowId) query.flowId = filters.flowId;
    if (filters.whatsappFlowId) query.whatsappFlowId = filters.whatsappFlowId;

    const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100);
    const page = Math.max(Number(filters.page) || 1, 1);
    const skip = (page - 1) * limit;

    const [campaigns, total] = await Promise.all([
      this.campaignModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      this.campaignModel.countDocuments(query),
    ]);

    const campaignIds = campaigns.map((c: any) => String(c._id)).filter(Boolean);
    const metricsMap = await this.getWhatsappFlowMetricsForCampaigns(workspaceId, campaignIds);

    const enrichedCampaigns = campaigns.map((c: any) => {
      const cid = String(c._id);
      const wfMetrics = metricsMap.get(cid) || {
        dispatched: 0,
        sent: 0,
        submitted: 0,
        expired: 0,
        submissionsCount: 0,
      };
      return {
        ...c,
        whatsappFlowId: c.whatsappFlowId ? String(c.whatsappFlowId) : null,
        flowSubmissionCount: wfMetrics.submissionsCount,
        flowSubmissionSummary: wfMetrics,
      };
    });

    return { campaigns: enrichedCampaigns, total, page, limit };
  }

  async getCampaignById(workspaceId: string, campaignId: string): Promise<any> {
    if (!this.campaignModel) {
      throw new NotFoundException('Campaign model unavailable');
    }
    const campaign = await this.campaignModel.findOne({ _id: campaignId, workspaceId }).lean();
    if (!campaign) {
      throw new NotFoundException('Campaign not found in this workspace');
    }

    let sessionSummary = { total: 0, active: 0, completed: 0, timed_out: 0, cancelled: 0 };
    if (this.campaignFlowSessionModel) {
      const sessions = await this.campaignFlowSessionModel
        .find({ workspaceId, campaignId: campaign._id.toString() })
        .select('status')
        .lean();
      sessionSummary = {
        total: sessions.length,
        active: sessions.filter((s) => s.status === 'active').length,
        completed: sessions.filter((s) => s.status === 'completed').length,
        timed_out: sessions.filter((s) => s.status === 'timed_out').length,
        cancelled: sessions.filter((s) => s.status === 'cancelled').length,
      };
    }

    const metricsMap = await this.getWhatsappFlowMetricsForCampaigns(workspaceId, [
      campaign._id.toString(),
    ]);
    const flowSubmissionSummary = metricsMap.get(campaign._id.toString()) || {
      dispatched: 0,
      sent: 0,
      submitted: 0,
      expired: 0,
      submissionsCount: 0,
    };

    return {
      ...campaign,
      whatsappFlowId: campaign.whatsappFlowId ? String(campaign.whatsappFlowId) : null,
      sessionSummary,
      flowSubmissionCount: flowSubmissionSummary.submissionsCount,
      flowSubmissionSummary,
    };
  }

  async getCampaignFlowSubmissions(
    workspaceId: string,
    campaignId: string,
    filters: { status?: string; limit?: number } = {},
  ): Promise<{
    campaignId: string;
    campaignName: string;
    campaignMode: string;
    whatsappFlowId: string | null;
    summary: {
      dispatched: number;
      sent: number;
      submitted: number;
      expired: number;
      submissionsCount: number;
      responseRate: number;
    };
    dispatches: any[];
    submissions: any[];
  }> {
    if (!this.campaignModel) {
      throw new NotFoundException('Campaign model unavailable');
    }
    const campaign = await this.campaignModel.findOne({ _id: campaignId, workspaceId }).lean();
    if (!campaign) {
      throw new NotFoundException('Campaign not found in this workspace');
    }

    const limit = Math.min(Math.max(Number(filters.limit) || 200, 1), 500);
    const cid = campaign._id.toString();

    const [allDispatches, submissions] = await Promise.all([
      this.whatsappFlowDispatchModel
        ? this.whatsappFlowDispatchModel
            .find({ workspaceId, campaignId: cid })
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean()
        : Promise.resolve([]),
      this.whatsappFlowSubmissionModel
        ? this.whatsappFlowSubmissionModel
            .find({ workspaceId, campaignId: cid })
            .sort({ submittedAt: -1, createdAt: -1 })
            .limit(limit)
            .lean()
        : Promise.resolve([]),
    ]);

    const dispatched = allDispatches.length;
    const sent = allDispatches.filter((d: any) => d.status === 'sent').length;
    const submitted = allDispatches.filter((d: any) => d.status === 'submitted').length;
    const expired = allDispatches.filter((d: any) => d.status === 'expired').length;
    const submissionsCount = submissions.length;
    const responseRate = dispatched > 0 ? Math.round((submissionsCount / dispatched) * 100) : 0;

    const filteredDispatches =
      filters.status && filters.status !== 'all'
        ? allDispatches.filter((d: any) => d.status === filters.status)
        : allDispatches;

    return {
      campaignId: cid,
      campaignName: campaign.name,
      campaignMode: campaign.campaignMode,
      whatsappFlowId: campaign.whatsappFlowId ? String(campaign.whatsappFlowId) : null,
      summary: {
        dispatched,
        sent,
        submitted,
        expired,
        submissionsCount,
        responseRate,
      },
      dispatches: filteredDispatches,
      submissions,
    };
  }

  async getCampaignSessions(
    workspaceId: string,
    campaignId?: string,
    filters: { status?: string; contactPhone?: string; limit?: number } = {},
  ): Promise<any[]> {
    if (!this.campaignFlowSessionModel) {
      return [];
    }

    const query: Record<string, any> = { workspaceId };
    if (campaignId) {
      // Verify campaign belongs to workspace if campaignId is specified
      if (this.campaignModel) {
        const exists = await this.campaignModel.findOne({ _id: campaignId, workspaceId }).select('_id').lean();
        if (!exists) {
          throw new NotFoundException('Campaign not found in this workspace');
        }
      }
      query.campaignId = campaignId;
    }
    if (filters.status && filters.status !== 'all') {
      query.status = filters.status;
    }
    if (filters.contactPhone) {
      const clean = filters.contactPhone.replace(/[\s+\-()]/g, '');
      if (clean) {
        query.contactPhone = { $regex: clean };
      }
    }

    const limit = Math.min(Math.max(Number(filters.limit) || 100, 1), 250);
    const sessions = await this.campaignFlowSessionModel
      .find(query)
      .sort({ lastActivityAt: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    if (sessions.length === 0) return [];

    // Enrich with campaignName for UI & API consumers
    let campaignMap = new Map<string, string>();
    if (this.campaignModel) {
      const campaignIds = Array.from(new Set(sessions.map((s) => String(s.campaignId)).filter(Boolean)));
      const campaigns = await this.campaignModel
        .find({ _id: { $in: campaignIds }, workspaceId })
        .select('_id name')
        .lean();
      campaignMap = new Map(campaigns.map((c: any) => [c._id.toString(), c.name]));
    }

    return sessions.map((s: any) => ({
      ...s,
      campaignName: campaignMap.get(String(s.campaignId)) || 'Campaign Flow',
    }));
  }

  async getCampaignStats(workspaceId: string): Promise<any> {
    const sentCount = await this.messageModel.countDocuments({ workspaceId, type: 'template', status: 'sent' });
    const failedCount = await this.messageModel.countDocuments({ workspaceId, type: 'template', status: 'failed' });
    const deliveredCount = await this.messageModel.countDocuments({ workspaceId, type: 'template', status: 'delivered' });
    const readCount = await this.messageModel.countDocuments({ workspaceId, type: 'template', status: 'read' });

    return {
      totalSent: sentCount + deliveredCount + readCount + failedCount,
      sent: sentCount,
      delivered: deliveredCount,
      read: readCount,
      failed: failedCount,
    };
  }
}
