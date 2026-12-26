import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Workspace, WorkspaceDocument } from '../../../database/schemas/workspace.schema.js';
import { Contact, ContactDocument } from '../../../database/schemas/contact.schema.js';
import { Conversation, ConversationDocument } from '../../../database/schemas/conversation.schema.js';
import { Message, MessageDocument } from '../../../database/schemas/message.schema.js';
import { Campaign, CampaignDocument } from '../../../database/schemas/campaign.schema.js';
import { SocketGateway } from '../../../socket/socket.gateway.js';
import { QueueService, QueueName } from '../../queue.service.js';
import { OutboundWebhookDispatcher } from '../../../outbound-webhooks/outbound-webhook.dispatcher.js';
import { SentimentService } from '../../../ai/sentiment.service.js';
import { FlowExecutionEngine } from '../../../flows/flow-execution.engine.js';
import { MessagesService } from '../../../messages/messages.service.js';
import { RagService } from '../../../ai/rag.service.js';
import { LeadExtractionService } from '../../../contacts/lead-extraction.service.js';
import { SubscriptionLockService, PlatformFeature } from '../../../common/services/subscription-lock.service.js';
import { RedisService } from '../../../common/services/redis.service.js';
import { CampaignFlowService } from '../../../flows/campaign-flow.service.js';
import { WhatsappFlowsService } from '../../../whatsapp-flows/whatsapp-flows.service.js';
import { ExecutionTraceService } from '../../../execution-traces/execution-trace.service.js';

interface MessageDebounceBuffer {
  workspace: WorkspaceDocument;
  conversation: ConversationDocument;
  contact: ContactDocument;
  messages: string[];
  timer: NodeJS.Timeout;
}

/**
 * InboundMessageListener
 *
 * Handles the `messages` array from a WhatsApp webhook change.value payload.
 * Responsible for:
 *   1. Upsert Contact → Conversation → Message (MongoDB)
 *   2. Emit real-time socket event (message.received)
 *   3. Dispatch outbound webhook: message.inbound
 *   4. Queue voice transcription if audio (AI)
 *   5. Debounce & aggregate rapid messages then:
 *      a. Run sentiment analysis → dispatch: sentiment.analyzed
 *      b. Run flow engine → dispatch: flow.executed / human.handover / lead.status_changed
 *      c. Fallback: AI auto-reply → dispatch: ai.replied / human.handover
 */
@Injectable()
export class InboundMessageListener implements OnModuleDestroy {
  private readonly logger = new Logger(InboundMessageListener.name);
  private readonly debounceBuffers: Map<string, MessageDebounceBuffer> = new Map();
  private readonly tzFormatterCache: Map<string, Intl.DateTimeFormat> = new Map();
  private readonly DEBOUNCE_MS = 4000;
  private readonly contactReplyTracker: Map<string, { count: number; resetAt: number }> = new Map();
  private readonly SPAM_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
  private readonly MAX_REPLIES_PER_WINDOW = 5;

  onModuleDestroy() {
    for (const buf of this.debounceBuffers.values()) {
      clearTimeout(buf.timer);
    }
    this.debounceBuffers.clear();
  }

  private getTimePartsInTimezone(tz: string): { day: number; hour: number; minute: number } {
    let fmt = this.tzFormatterCache.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      this.tzFormatterCache.set(tz, fmt);
    }
    const parts = fmt.formatToParts(new Date());
    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return { day: dayMap[weekdayStr] ?? 1, hour, minute };
  }

  constructor(
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    private readonly socketGateway: SocketGateway,
    private readonly queueService: QueueService,
    private readonly dispatcher: OutboundWebhookDispatcher,
    private readonly sentimentService: SentimentService,
    private readonly flowExecutionEngine: FlowExecutionEngine,
    private readonly messagesService: MessagesService,
    private readonly ragService: RagService,
    private readonly leadExtractionService: LeadExtractionService,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly campaignFlowService?: CampaignFlowService,
    @Optional() private readonly whatsappFlowsService?: WhatsappFlowsService,
    @Optional() @InjectModel(Campaign.name) private readonly campaignModel?: Model<CampaignDocument>,
    @Optional() @InjectModel(Workspace.name) private readonly workspaceModel?: Model<WorkspaceDocument>,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) { }

  /**
   * Handle the messages array from a WhatsApp webhook change value.
   * Called by WebhookWorker for each workspace-matched change.
   */
  async handle(val: any, workspace: WorkspaceDocument): Promise<void> {
    if (!val.messages || val.messages.length === 0) return;

    const phoneNumberId = val.metadata?.phone_number_id;
    const profile = val.contacts?.[0]?.profile;
    const contactName = profile?.name || 'WhatsApp User';

    if (val.messages.length === 1) {
      await this.processMessage(val.messages[0], workspace, phoneNumberId, contactName);
      return;
    }

    await Promise.allSettled(
      val.messages.map((msg: any) =>
        this.processMessage(msg, workspace, phoneNumberId, contactName),
      ),
    );
  }

  private async processMessage(
    msg: any,
    workspace: WorkspaceDocument,
    phoneNumberId: string,
    contactName: string,
  ): Promise<void> {
    const rawPhone = msg.from;
    const phone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`;
    const workspaceId = workspace._id.toString();

    // ── 1. Upsert Contact (Atomic to eliminate race conditions) ─────
    const contact = await this.contactModel.findOneAndUpdate(
      { workspaceId, phone },
      {
        $setOnInsert: {
          workspaceId,
          phone,
          name: contactName,
          consentGiven: true,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    if (!contact || contact.deletionRequestedAt) {
      this.logger.log(`[InboundMessage] Contact ${phone} requested deletion or unavailable. Skipping.`);
      await this.traceService?.recordStep({
        stage: 'compliance_check',
        name: 'Contact Availability / Deletion Check',
        component: 'InboundMessageListener',
        status: 'skipped',
        summary: `Contact ${phone} requested deletion or is unavailable`,
        input: { phone, workspaceId },
        output: { skipped: true, reason: 'deletion_requested_or_unavailable' },
      });
      await this.traceService?.completeTrace(undefined, { status: 'skipped' });
      return;
    }

    // ── 2. Upsert Conversation (Atomic to prevent duplicate threads) ─
    const now = new Date();
    const windowExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const conversation = await this.conversationModel.findOneAndUpdate(
      {
        workspaceId,
        contactId: contact._id.toString(),
        phoneNumberId,
      },
      {
        $set: {
          lastMessageAt: now,
          lastInboundAt: now,
          windowExpiresAt,
        },
        $setOnInsert: {
          workspaceId,
          contactId: contact._id.toString(),
          phoneNumberId,
          sentiment: 'neutral',
          status: 'open',
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    if (!conversation) {
      this.logger.error(`[InboundMessage] Failed to atomically resolve conversation for contact ${phone}`);
      return;
    }

    // ── 3. Upsert Message (idempotent) ───────────────────────────────
    let messageRecord = await this.messageModel.findOne({ waMessageId: msg.id });
    if (messageRecord) {
      await this.traceService?.recordStep({
        stage: 'db_upsert',
        name: 'Idempotency Check (Message Deduplication)',
        component: 'InboundMessageListener',
        status: 'skipped',
        summary: `Duplicate waMessageId ${msg.id} already processed`,
        input: { waMessageId: msg.id, phone },
        output: { duplicate: true, existingMessageId: messageRecord._id.toString() },
      });
      await this.traceService?.completeTrace(undefined, { status: 'skipped' });
      return; // Already processed (duplicate delivery)
    }

    let messageBody: string | null = null;
    let mediaUrl: string | null = null;
    if (msg.type === 'text') {
      messageBody = msg.text?.body || '';
    } else if (msg.type === 'interactive') {
      if (msg.interactive?.type === 'nfm_reply') {
        const rawJson = msg.interactive?.nfm_reply?.response_json || '{}';
        try {
          const parsedObj = JSON.parse(rawJson);
          const { flow_token: _tok, ...answers } = parsedObj || {};
          const lines = Object.entries(answers).map(
            ([k, v]) => `• ${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`,
          );
          messageBody =
            lines.length > 0
              ? `Submitted WhatsApp Flow:\n${lines.join('\n')}`
              : 'Submitted WhatsApp Flow';
        } catch {
          messageBody = msg.interactive?.nfm_reply?.body || '[WhatsApp Flow Submission]';
        }
      } else {
        messageBody =
          msg.interactive?.button_reply?.title ||
          msg.interactive?.list_reply?.title ||
          '[Interactive Message]';
      }
    } else if (msg.type === 'button') {
      messageBody = msg.button?.text || msg.button?.payload || '[Button Reply]';
    } else if (msg.type === 'image') {
      messageBody = msg.image?.caption || '[Image]';
      mediaUrl = msg.image?.id ? `/api/messages/media/${msg.image.id}` : null;
    } else if (msg.type === 'document') {
      messageBody = msg.document?.caption || msg.document?.filename || '[Document]';
      mediaUrl = msg.document?.id ? `/api/messages/media/${msg.document.id}` : null;
    } else if (msg.type === 'video') {
      messageBody = msg.video?.caption || '[Video]';
      mediaUrl = msg.video?.id ? `/api/messages/media/${msg.video.id}` : null;
    } else if (msg.type === 'audio') {
      messageBody = '[Voice Note]';
      mediaUrl = msg.audio?.id ? `/api/messages/media/${msg.audio.id}` : null;
    } else {
      messageBody = `[Media: ${msg.type}]`;
    }

    const createdMsg = await this.messageModel.create({
      workspaceId,
      conversationId: conversation._id.toString(),
      waMessageId: msg.id,
      direction: 'inbound',
      type: msg.type,
      status: 'delivered',
      body: messageBody,
      mediaUrl,
    });

    messageRecord = createdMsg;

    const activeTraceId = this.traceService?.getActiveTraceId();
    await this.traceService?.updateTraceMeta(activeTraceId, {
      workspaceId,
      workspaceName: (workspace as any).name || null,
      actorPhone: phone,
      messageId: createdMsg._id.toString(),
      waMessageId: msg.id,
      conversationId: conversation._id.toString(),
      title: `Inbound ${msg.type} from ${contact.name || phone}: "${(messageBody || '').slice(0, 50)}"`,
    });

    await this.traceService?.recordStep({
      stage: 'db_upsert',
      name: 'Upsert Contact, Conversation & Inbound Message',
      component: 'InboundMessageListener',
      status: 'success',
      summary: `Saved ${msg.type} message from ${phone} (conv: ${conversation._id.toString()})`,
      input: {
        rawMessage: msg,
        phone,
        contactName,
        phoneNumberId,
      },
      output: {
        contactId: contact._id.toString(),
        conversationId: conversation._id.toString(),
        messageId: createdMsg._id.toString(),
        waMessageId: msg.id,
        parsedType: msg.type,
        parsedBody: messageBody,
        mediaUrl,
      },
    });

    // ── 4. Real-time socket emit ─────────────────────────────────────
    const socketPayload = {
      message: createdMsg,
      contact,
      conversation,
    };
    this.socketGateway.emitToWorkspace(workspaceId, 'message.received', socketPayload);
    await this.traceService?.recordStep({
      stage: 'socket_emit',
      name: 'Emit Socket Event: message.received',
      component: 'SocketGateway',
      status: 'success',
      summary: `Broadcasted message.received to workspace ${workspaceId}`,
      input: { event: 'message.received', workspaceId, messageId: createdMsg._id.toString() },
      output: { emitted: true },
    });

    // ── 5. Dispatch outbound webhook: message.inbound ────────────────
    this.dispatcher.dispatchEvent(workspaceId, 'message.inbound', {
      message: {
        id: createdMsg._id.toString(),
        waMessageId: msg.id,
        type: msg.type,
        body: messageBody,
        direction: 'inbound',
        status: 'delivered',
        createdAt: (createdMsg as any).createdAt,
      },
      contact: {
        id: contact._id.toString(),
        phone: contact.phone,
        name: contact.name,
      },
      conversation: {
        id: conversation._id.toString(),
        sentiment: conversation.sentiment,
      },
    }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher error: ${err.message}`));

    // ── 6. Voice transcription queue ────────────────────────────────
    if (workspace.aiSettings?.voiceTranscriptionEnabled && msg.type === 'audio') {
      await this.queueService.addJob(QueueName.AUDIO_PROCESSOR, 'transcribe-voice', {
        messageId: createdMsg._id.toString(),
        mediaId: msg.audio?.id,
        workspaceId: workspaceId.toString(),
      });
    }

    // ── DPDP Act 2023 & WhatsApp Business Policy: Opt-Out / Opt-In Handling ──
    const cleanLowerBody = messageBody ? messageBody.trim().toLowerCase() : '';
    const isOptOutKeyword = /^(stop|unsubscribe|cancel|optout|opt out|quit|revoke)$/i.test(cleanLowerBody);
    const isOptInKeyword = /^(start|unstop)$/i.test(cleanLowerBody);

    if (isOptOutKeyword) {
      this.logger.log(`[InboundMessage] Opt-out keyword received from ${phone}. Setting optedOut=true.`);
      contact.optedOut = true;
      contact.consentGiven = false;
      await contact.save();

      await this.traceService?.recordStep({
        stage: 'compliance_check',
        name: 'DPDP / WhatsApp Opt-Out Keyword Detected',
        component: 'InboundMessageListener',
        status: 'warning',
        summary: `Keyword "${cleanLowerBody}" matched; contact opted out`,
        input: { phone, messageBody: cleanLowerBody },
        output: { optedOut: true, consentGiven: false },
      });

      try {
        await MessagesService.runAsAutomation(() =>
          this.messagesService.sendTextMessage(workspaceId, {
            to: phone,
            body: 'You have been successfully unsubscribed from automated WhatsApp messages. To resubscribe at any time, reply START.',
          }),
        );
      } catch (err: any) {
        this.logger.warn(`[InboundMessage] Failed to dispatch opt-out confirmation to ${phone}: ${err.message}`);
      }

      this.dispatcher.dispatchEvent(workspaceId, 'compliance.opt_out', {
        contactId: contact._id.toString(),
        phone: contact.phone,
        keyword: cleanLowerBody,
        timestamp: new Date(),
      }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher error: ${err.message}`));

      await this.traceService?.completeTrace(undefined, { status: 'success' });
      return; // Halt all further automation
    }

    if (isOptInKeyword) {
      this.logger.log(`[InboundMessage] Opt-in keyword received from ${phone}. Restoring consent.`);
      contact.optedOut = false;
      contact.consentGiven = true;
      await contact.save();

      await this.traceService?.recordStep({
        stage: 'compliance_check',
        name: 'WhatsApp Opt-In Keyword Detected',
        component: 'InboundMessageListener',
        status: 'success',
        summary: `Keyword "${cleanLowerBody}" matched; consent restored`,
        input: { phone, messageBody: cleanLowerBody },
        output: { optedOut: false, consentGiven: true },
      });

      try {
        await MessagesService.runAsAutomation(() =>
          this.messagesService.sendTextMessage(workspaceId, {
            to: phone,
            body: 'Welcome back! You have successfully resubscribed to WhatsApp notifications.',
          }),
        );
      } catch (err: any) {
        this.logger.warn(`[InboundMessage] Failed to dispatch opt-in confirmation to ${phone}: ${err.message}`);
      }

      this.dispatcher.dispatchEvent(workspaceId, 'compliance.opt_in', {
        contactId: contact._id.toString(),
        phone: contact.phone,
        timestamp: new Date(),
      }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher error: ${err.message}`));

      await this.traceService?.completeTrace(undefined, { status: 'success' });
      return; // Finished handling opt-in command
    }

    if (contact.optedOut) {
      this.logger.log(`[InboundMessage] Contact ${phone} is opted out. Storing message but halting AI/flow automation.`);
      await this.traceService?.recordStep({
        stage: 'compliance_check',
        name: 'Contact Opt-Out Gate',
        component: 'InboundMessageListener',
        status: 'skipped',
        summary: `Contact ${phone} is opted out — halted automation`,
        input: { phone, optedOut: true },
        output: { halted: true },
      });
      await this.traceService?.completeTrace(undefined, { status: 'skipped' });
      return;
    }

    // ── Memory Optimization: Evict stale tracker entries if map size grows ──
    if (this.contactReplyTracker.size > 200) {
      const now = Date.now();
      for (const [key, val] of this.contactReplyTracker.entries()) {
        if (now > val.resetAt) {
          this.contactReplyTracker.delete(key);
        }
      }
    }

    // ── 6b. Native Meta WhatsApp Flow nfm_reply Submission Handling ──
    if (
      msg.type === 'interactive' &&
      msg.interactive?.type === 'nfm_reply' &&
      this.whatsappFlowsService
    ) {
      try {
        const rawResponseJson = msg.interactive?.nfm_reply?.response_json || '{}';
        const nfmResult = await this.whatsappFlowsService.handleNfmReplySubmission({
          workspaceId,
          contact,
          conversationId: conversation._id.toString(),
          waMessageId: msg.id,
          rawResponseJson,
        });

        const nfmCampaignId = nfmResult?.campaignId;
        if (nfmCampaignId) {
          if (this.campaignModel && /^[0-9a-fA-F]{24}$/.test(String(nfmCampaignId))) {
            const deliveries = Array.isArray(nfmResult?.webhookDeliveries)
              ? nfmResult.webhookDeliveries
              : [];
            const deliveredOk = deliveries.filter((d) => d?.status === 'success').length;
            const deliveredFail = deliveries.filter((d) => d?.status === 'failed').length;
            const incFields: Record<string, number> = {
              repliedCount: 1,
              flowCompletedCount: 1,
            };
            if (deliveries.length > 0) {
              incFields['webhookDeliverySummary.totalDispatched'] = deliveries.length;
              incFields['webhookDeliverySummary.totalSuccess'] = deliveredOk;
              incFields['webhookDeliverySummary.totalFailed'] = deliveredFail;
            }
            await this.campaignModel
              .findByIdAndUpdate(nfmCampaignId, {
                $inc: incFields,
                ...(deliveries.length > 0
                  ? {
                    $set: {
                      'webhookDeliverySummary.lastEvent': 'whatsapp_flow.submitted',
                      'webhookDeliverySummary.lastDispatchedAt': new Date(),
                    },
                  }
                  : {}),
              })
              .catch((err) =>
                this.logger.warn(
                  `[InboundMessage] Failed updating campaign metrics for ${nfmCampaignId}: ${err.message}`,
                ),
              );
          }

          this.socketGateway.emitToWorkspace(workspaceId, 'campaign:progress', {
            campaignId: String(nfmCampaignId),
            contactPhone: phone,
            whatsappFlowId: nfmResult.whatsappFlowId || null,
            submissionId: nfmResult.submissionId || null,
          });
        }

        if (typeof (this.flowExecutionEngine as any).executeFlowForWhatsappFlowSubmission === 'function') {
          await (this.flowExecutionEngine as any)
            .executeFlowForWhatsappFlowSubmission(workspaceId, conversation, contact, {
              whatsappFlowId: nfmResult.whatsappFlowId,
              metaFlowId: nfmResult.metaFlowId,
              triggerAutomationFlowId: nfmResult.triggerAutomationFlowId,
              parsedResponses: nfmResult.parsedResponses,
            })
            .catch((err: any) =>
              this.logger.warn(
                `[InboundMessage] Follow-up automation error after nfm_reply: ${err.message}`,
              ),
            );
        } else if (nfmResult.triggerAutomationFlowId) {
          await this.flowExecutionEngine
            .executeFlowById(workspaceId, nfmResult.triggerAutomationFlowId, {
              recipientPhone: contact.phone,
              recipientName: contact.name || undefined,
              variables: nfmResult.parsedResponses,
              triggerPayload: {
                whatsappFlowId: nfmResult.whatsappFlowId,
                metaFlowId: nfmResult.metaFlowId,
                ...nfmResult.parsedResponses,
              },
            })
            .catch((err: any) =>
              this.logger.warn(
                `[InboundMessage] Follow-up automation error after nfm_reply: ${err.message}`,
              ),
            );
        }

        if (nfmResult.suppressAiAutoReply) {
          this.logger.log(
            `[InboundMessage] Recorded WhatsApp Flow nfm_reply from ${phone} (flow_token=${nfmResult.flowToken}). Suppressing generic AI auto-reply.`,
          );
          await this.traceService?.recordStep({
            stage: 'whatsapp_flow',
            name: 'WhatsApp Flow nfm_reply Processed',
            component: 'WhatsappFlowsService',
            status: 'success',
            summary: `Recorded nfm_reply submission (flow_token=${nfmResult.flowToken || 'none'})`,
            input: { waMessageId: msg.id, phone },
            output: nfmResult,
          });
          await this.traceService?.completeTrace(undefined, { status: 'success' });
          return;
        }
      } catch (err: any) {
        this.logger.error(`[InboundMessage] Error recording nfm_reply submission: ${err.message}`);
        await this.traceService?.recordStep({
          stage: 'whatsapp_flow',
          name: 'WhatsApp Flow nfm_reply Processing Failed',
          component: 'WhatsappFlowsService',
          status: 'failed',
          summary: err.message,
          input: { waMessageId: msg.id, phone },
          error: err,
        });
      }
    }

    // ── 7. Check Active Conversational Campaign Flows & Broadcast Interception ──
    if (this.campaignFlowService && messageBody) {
      let buttonId: string | undefined;
      if (msg.type === 'interactive') {
        buttonId = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id;
      } else if (msg.type === 'button') {
        buttonId = msg.button?.payload || msg.button?.text;
      }
      const interceptedByCampaign = await this.campaignFlowService.handleCampaignInboundInterception(
        workspaceId,
        phone,
        contact._id.toString(),
        messageBody,
        buttonId,
      );
      if (interceptedByCampaign) {
        this.logger.log(`[InboundMessage] Inbound reply from ${phone} handled by Campaign. Suppressing generic AI auto-reply.`);
        await this.traceService?.recordStep({
          stage: 'campaign_flow',
          name: 'Conversational Campaign Flow Intercepted Message',
          component: 'CampaignFlowService',
          status: 'success',
          summary: `Reply from ${phone} handled by active campaign flow`,
          input: { phone, messageBody, buttonId },
          output: { interceptedByCampaign: true },
        });
        await this.traceService?.completeTrace(undefined, { status: 'success' });
        return;
      }
    }

    // ── 8. Debounced flow / auto-reply ──────────────────────────────
    if (messageBody) {
      await this.traceService?.recordStep({
        stage: 'debounce_wait',
        name: `Schedule Debounce Buffer (${this.DEBOUNCE_MS}ms)`,
        component: 'InboundMessageListener',
        status: 'success',
        summary: `Buffered message for ${this.DEBOUNCE_MS}ms aggregation window`,
        input: { conversationId: conversation._id.toString(), messageBody },
        output: { debounceMs: this.DEBOUNCE_MS },
      });
      this.bufferAndExecute(workspace, conversation, contact, messageBody, activeTraceId);
    }
  }

  /**
   * Buffers rapid messages per conversation and triggers flow/sentiment
   * ONCE for the aggregated text after the debounce window.
   * Utilizes distributed Redis list + timestamp versioning across pods, with graceful local fallback.
   */
  private async bufferAndExecute(
    workspace: WorkspaceDocument,
    conversation: ConversationDocument,
    contact: ContactDocument,
    messageBody: string,
    traceId?: string,
  ): Promise<void> {
    const convId = conversation._id.toString();

    if (this.redisService) {
      try {
        const redis = this.redisService.getClient();
        const listKey = `debounce:msgs:${convId}`;
        const versionKey = `debounce:ver:${convId}`;
        const version = `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

        this.logger.debug("[REDISSERVICE-ACTiVE]: ", listKey, version, versionKey);
        await redis.rpush(listKey, messageBody);
        await redis.expire(listKey, 60);
        await redis.set(versionKey, version, 'EX', 30);

        setTimeout(async () => {
          try {
            const currentVersion = await redis.get(versionKey);
            this.logger.log("CURRENT VERSION: ", currentVersion, " | VERSION: ", version);
            if (currentVersion !== version) {
              return; // Newer message arrived within debounce window on this or peer pod
            }

            const messages = await redis.lrange(listKey, 0, -1);
            await redis.del(listKey);
            await redis.del(versionKey);

            this.logger.log("MESSAGES: ", messages);

            if (!messages || messages.length === 0) return;
            const combinedBody = messages.join('\n');
            if (traceId && this.traceService) {
              this.logger.warn("INSIDE TRACE SERVICE IN REDIS")
              await this.traceService.runWithTrace(traceId, () =>
                this.executeDebouncedActions(workspace, conversation, contact, combinedBody, traceId),
              );
            } else {
              await this.executeDebouncedActions(workspace, conversation, contact, combinedBody);
            }
          } catch (err: any) {
            this.logger.error(`[InboundMessage] Distributed Redis debounce execution error for ${convId}: ${err.message}`);
          }
        }, this.DEBOUNCE_MS);
        return;
      } catch (err: any) {
        this.logger.warn(`[InboundMessage] Redis debounce buffer error: ${err.message}, falling back to local timer`);
      }
    }

    // In-memory fallback
    let buffer = this.debounceBuffers.get(convId);
    if (buffer) {
      clearTimeout(buffer.timer);
      buffer.messages.push(messageBody);
    } else {
      buffer = {
        workspace,
        conversation,
        contact,
        messages: [messageBody],
        timer: setTimeout(() => { }, 0),
      };
      this.debounceBuffers.set(convId, buffer);
    }

    buffer.timer = setTimeout(async () => {
      const current = this.debounceBuffers.get(convId);
      this.logger.log("current: ", current);
      this.debounceBuffers.delete(convId);
      if (!current || current.messages.length === 0) return;

      const combinedBody = current.messages.join('\n');
      if (traceId && this.traceService) {
        await this.traceService.runWithTrace(traceId, () =>
          this.executeDebouncedActions(workspace, conversation, contact, combinedBody, traceId),
        );
      } else {
        await this.executeDebouncedActions(workspace, conversation, contact, combinedBody);
      }
    }, this.DEBOUNCE_MS);
  }

  private async executeDebouncedActions(
    workspace: WorkspaceDocument,
    conversation: ConversationDocument,
    contact: ContactDocument,
    combinedBody: string,
    traceId?: string,
  ): Promise<void> {
    const convId = conversation._id.toString();
    const workspaceId = workspace._id.toString();
    this.logger.log(`[InboundMessage] Debounce fired for ${convId}: "${combinedBody.substring(0, 80)}"`);

    const activeTraceId = traceId || this.traceService?.getActiveTraceId();

    try {
      await this.traceService?.recordStep(
        {
          stage: 'debounce_fired',
          name: 'Debounce Window Completed & Aggregated Text',
          component: 'InboundMessageListener',
          status: 'success',
          summary: `Aggregated message text (${combinedBody.length} chars)`,
          input: { conversationId: convId, workspaceId },
          output: { combinedBody },
        },
        activeTraceId,
      );
      // Re-fetch latest conversation & workspace to pick up mid-debounce toggles (e.g. isHumanTakeover, autoReplySettings)
      const latestConv =
        typeof (this.conversationModel as any).findById === 'function'
          ? (await (this.conversationModel as any).findById(convId)) || conversation
          : conversation;
      const latestWorkspace =
        this.workspaceModel && typeof (this.workspaceModel as any).findById === 'function'
          ? (await (this.workspaceModel as any).findById(workspaceId)) || workspace
          : workspace;

      // ── A. Sentiment Analysis & Unified Token Consolidation ────────
      let sentiment: string = latestConv.sentiment || 'neutral';
      if (latestWorkspace.aiSettings?.sentimentAnalysisEnabled !== false) {
        const sentStart = Date.now();
        sentiment = await this.sentimentService.analyzeConversationSentiment(
          workspaceId,
          convId,
          combinedBody,
        );
        this.logger.log(`[InboundMessage] Sentiment for ${convId}: ${sentiment}`);
        await this.traceService?.recordStep(
          {
            stage: 'sentiment_ai',
            name: 'Analyze Conversation Sentiment',
            component: 'SentimentService',
            status: 'success',
            durationMs: Date.now() - sentStart,
            summary: `Detected sentiment: ${sentiment}`,
            input: { workspaceId, conversationId: convId, text: combinedBody },
            output: { sentiment },
          },
          activeTraceId,
        );

        // Dispatch: sentiment.analyzed
        this.dispatcher.dispatchEvent(workspaceId, 'sentiment.analyzed', {
          conversationId: convId,
          contactId: contact._id.toString(),
          sentiment,
          analyzedText: combinedBody.substring(0, 200),
        }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher (sentiment) error: ${err.message}`));
      }

      const canAutoReply = this.subscriptionLockService
        ? await this.subscriptionLockService.hasFeatureAccess(workspaceId, PlatformFeature.AUTO_REPLY)
        : (latestWorkspace.plan !== 'free');

      if (!canAutoReply) {
        this.logger.log(`[InboundMessage] Free workspace ${workspaceId}: automatic flows and auto-replies locked.`);
        await this.traceService?.recordStep(
          {
            stage: 'subscription_gate',
            name: 'Check Auto-Reply & Flow Plan Access',
            component: 'SubscriptionLockService',
            status: 'skipped',
            summary: 'AUTO_REPLY feature locked for current plan',
            input: { workspaceId, feature: PlatformFeature.AUTO_REPLY },
            output: { allowed: false },
          },
          activeTraceId,
        );
        await this.traceService?.completeTrace(activeTraceId, { status: 'success' });
        return;
      }

      // ── B. Flow Engine ─────────────────────────────────────────
      const flowResult = await this.flowExecutionEngine.executeFlowForInboundMessage(
        workspaceId,
        latestConv,
        contact,
        combinedBody,
        sentiment,
      );
      console.log("FLOW_RESULT: ", flowResult);
      if (flowResult.executed) {
        this.logger.log(`[InboundMessage] Flow "${flowResult.flowName}" executed. Actions: ${flowResult.actionsTaken?.join(', ')}`);

        // Dispatch: flow.executed (respecting flow-level targetWebhookIds / externalWebhookUrls if present)
        const flowTargetIds = (flowResult as any).targetWebhookIds;
        const flowExtUrls = (flowResult as any).externalWebhookUrls;
        const flowEventPayload: Record<string, any> = {
          flowId: flowResult.flowId,
          flowName: flowResult.flowName,
          actionsTaken: flowResult.actionsTaken,
          ...((flowResult as any).variables ? { variables: (flowResult as any).variables } : {}),
          ...((flowResult as any).apiResponses ? { apiResponses: (flowResult as any).apiResponses } : {}),
          contact: {
            id: contact._id.toString(),
            phone: contact.phone,
            name: contact.name,
          },
          conversationId: convId,
        };
        const dispatchPromise =
          (Array.isArray(flowTargetIds) && flowTargetIds.length > 0) ||
            (Array.isArray(flowExtUrls) && flowExtUrls.length > 0)
            ? (this.dispatcher as any).dispatchEvent(workspaceId, 'flow.executed', flowEventPayload, {
              targetWebhookIds: flowTargetIds,
              externalWebhookUrls: flowExtUrls,
              includeSubscribed: true,
            })
            : this.dispatcher.dispatchEvent(workspaceId, 'flow.executed', flowEventPayload);
        dispatchPromise.catch((err: any) =>
          this.logger.error(`[InboundMessage] Dispatcher (flow) error: ${err.message}`),
        );

        // Dispatch: human.handover if flow included human_handoff action
        const hadHumanHandoff = flowResult.actionsTaken?.some((a) => a.startsWith('human_handoff'));
        if (hadHumanHandoff) {
          latestConv.needsHumanIntervention = true;
          if (typeof latestConv.save === 'function') {
            await Promise.resolve(latestConv.save()).catch(() => { });
          }
          this.dispatcher.dispatchEvent(workspaceId, 'human.handover', {
            reason: 'flow_escalation',
            triggeredBy: 'flow_engine',
            flowId: flowResult.flowId,
            flowName: flowResult.flowName,
            contact: { id: contact._id.toString(), phone: contact.phone, name: contact.name },
            conversation: { id: convId, sentiment: latestConv.sentiment },
          }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher (human.handover) error: ${err.message}`));
        }
      } else if (latestWorkspace.autoReplySettings?.enabled) {
        // ── C. AI Auto-reply fallback ──────────────────────────
        await MessagesService.runAsAutomation(() =>
          this.runAutoReply(latestWorkspace, latestConv, contact, combinedBody),
        );
      } else {
        await this.traceService?.recordStep(
          {
            stage: 'ai_rag',
            name: 'AI Auto-Reply Fallback Check',
            component: 'InboundMessageListener',
            status: 'skipped',
            summary: 'No matching flow executed and AI Auto-Reply is disabled',
            input: { flowExecuted: false, autoReplyEnabled: false },
            output: { action: 'none' },
          },
          activeTraceId,
        );
      }
      await this.traceService?.completeTrace(activeTraceId, { status: 'success' });
    } catch (err: any) {
      this.logger.error(`[InboundMessage] Debounce execution error for ${convId}: ${err.message}`);
      await this.traceService?.recordStep(
        {
          stage: 'debounce_error',
          name: 'Debounced Automation Execution Failed',
          component: 'InboundMessageListener',
          status: 'failed',
          summary: err.message,
          error: err,
        },
        activeTraceId,
      );
      await this.traceService?.completeTrace(activeTraceId, {
        status: 'failed',
        errorMessage: err.message,
      });
    }
  }

  async runAutoReply(
    workspace: WorkspaceDocument,
    conversation: ConversationDocument,
    contact: ContactDocument,
    userQuery: string,
  ): Promise<void> {
    const settings = workspace.autoReplySettings;
    if (!settings || !settings.enabled) return;

    const workspaceId = workspace._id.toString();

    if ((conversation as any).isHumanTakeover) {
      this.logger.log(`[InboundMessage] Human takeover active for ${conversation._id}. Skipping auto-reply.`);
      await this.traceService?.recordStep({
        stage: 'ai_rag',
        name: 'AI Auto-Reply Gate (Human Takeover)',
        component: 'InboundMessageListener',
        status: 'skipped',
        summary: 'Skipped because human agent takeover is active',
        input: { conversationId: conversation._id.toString(), isHumanTakeover: true },
        output: { skipped: true },
      });
      return;
    }

    // 1. Anti-Spam Rate Limiter (Loop Prevention) via Distributed Redis
    const spamKey = `antispam:${workspaceId}:${contact.phone}`;
    let isRateLimited = false;

    if (this.redisService) {
      try {
        const redis = this.redisService.getClient();
        const currentCount = await redis.incr(spamKey);
        if (currentCount === 1) {
          await redis.expire(spamKey, Math.floor(this.SPAM_WINDOW_MS / 1000));
        }
        if (currentCount > this.MAX_REPLIES_PER_WINDOW) {
          isRateLimited = true;
        }
      } catch (err: any) {
        this.logger.warn(`[InboundMessage] Redis anti-spam check error: ${err.message}`);
      }
    } else {
      const now = Date.now();
      const contactKey = `${workspaceId}:${contact.phone}`;
      let tracker = this.contactReplyTracker.get(contactKey);

      if (!tracker || now > tracker.resetAt) {
        tracker = { count: 0, resetAt: now + this.SPAM_WINDOW_MS };
        this.contactReplyTracker.set(contactKey, tracker);
      }
      tracker.count++;

      if (tracker.count > this.MAX_REPLIES_PER_WINDOW) {
        isRateLimited = true;
      }
    }

    if (isRateLimited) {
      this.logger.warn(`[InboundMessage] Anti-spam triggered for ${contact.phone} (>5 replies in 5m). Halting AI auto-reply.`);
      conversation.isHumanTakeover = true;
      conversation.needsHumanIntervention = true;
      await conversation.save();

      this.socketGateway.emitToWorkspace(workspaceId, 'escalation.alert', {
        messageId: conversation._id.toString(),
        conversationId: conversation._id.toString(),
        sentiment: 'urgent',
        body: `Anti-spam loop protection: Contact ${contact.phone} received 5 consecutive AI replies within 5 minutes. Automated replies halted.`,
        timestamp: new Date(),
      });

      this.dispatcher.dispatchEvent(workspaceId, 'human.handover', {
        reason: 'anti_spam_limit_exceeded',
        triggeredBy: 'auto_reply_limiter',
        contact: { id: contact._id.toString(), phone: contact.phone, name: contact.name },
        conversation: { id: conversation._id.toString(), sentiment: 'urgent' },
      }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher error: ${err.message}`));

      return;
    }

    // 2. Business Operating Hours & Out-of-Hours Check
    const operatingHours = settings.operatingHours;
    if (operatingHours && operatingHours.enabled) {
      try {
        const tz = operatingHours.timezone || 'Asia/Kolkata';
        const { day: currentDay, hour: currentHour, minute: currentMinute } =
          this.getTimePartsInTimezone(tz);
        const currentTimeMinutes = currentHour * 60 + currentMinute;

        const [rawStartH, rawStartM] = (operatingHours.startTime || '09:00').split(':').map(Number);
        const [rawEndH, rawEndM] = (operatingHours.endTime || '18:00').split(':').map(Number);
        const startH = Number.isFinite(rawStartH) ? rawStartH : 9;
        const startM = Number.isFinite(rawStartM) ? rawStartM : 0;
        const endH = Number.isFinite(rawEndH) ? rawEndH : 18;
        const endM = Number.isFinite(rawEndM) ? rawEndM : 0;
        const startTotal = startH * 60 + startM;
        const endTotal = endH * 60 + endM;

        const isWorkDay = Array.isArray(operatingHours.workDays) ? operatingHours.workDays.includes(currentDay) : true;
        const isWithinHours = isWorkDay && currentTimeMinutes >= startTotal && currentTimeMinutes < endTotal;

        if (settings.outOfHoursOnly && isWithinHours) {
          this.logger.log(`[InboundMessage] Business is currently OPEN (within operating hours). Skipping auto-reply for human staff.`);
          return;
        }

        if (!isWithinHours && settings.outOfHoursMessage && settings.outOfHoursOnly) {
          await this.messagesService.sendTextMessage(workspaceId, {
            to: contact.phone,
            body: settings.outOfHoursMessage,
          });
          return;
        }
      } catch (err: any) {
        this.logger.warn(`[InboundMessage] Operating hours check error: ${err.message}`);
      }
    }

    const ragStart = Date.now();
    const ragResult = await this.ragService.queryKnowledgeBase(
      workspaceId,
      userQuery,
      conversation._id.toString(),
    );
    const threshold = settings.confidenceThreshold ?? 0.70;

    await this.traceService?.recordStep({
      stage: 'ai_rag',
      name: 'Query Knowledge Base (RAG)',
      component: 'RagService',
      status: 'success',
      durationMs: Date.now() - ragStart,
      summary: ragResult.answer
        ? `Confidence ${ragResult.confidenceScore ?? 'N/A'} (threshold ${threshold})`
        : 'No RAG answer generated',
      input: { workspaceId, conversationId: conversation._id.toString(), query: userQuery, threshold },
      output: ragResult,
    });

    // Automatically parse & persist extracted lead attributes if detected
    if (ragResult.userDetails) {
      this.leadExtractionService
        .processExtractedLead(
          workspaceId,
          contact._id.toString(),
          contact.phone,
          ragResult.userDetails,
          userQuery,
          ragResult.confidenceScore,
        )
        .catch((err) =>
          this.logger.warn(`[InboundMessage] Lead extraction execution error: ${err.message}`),
        );
    }

    if (ragResult.answer && (ragResult.confidenceScore === undefined || ragResult.confidenceScore >= threshold)) {
      this.logger.log(`[InboundMessage] AI auto-reply triggered. Confidence: ${ragResult.confidenceScore}`);

      await this.messagesService.sendTextMessage(workspaceId, {
        to: contact.phone,
        body: ragResult.answer,
      });

      // Dispatch: ai.replied
      this.dispatcher.dispatchEvent(workspaceId, 'ai.replied', {
        replyBody: ragResult.answer,
        confidenceScore: ragResult.confidenceScore,
        threshold,
        query: userQuery,
        contact: { id: contact._id.toString(), phone: contact.phone, name: contact.name },
        conversation: { id: conversation._id.toString(), sentiment: conversation.sentiment },
      }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher (ai.replied) error: ${err.message}`));

    } else if (settings.fallbackToHuman) {
      this.logger.warn(`[InboundMessage] AI confidence ${ragResult.confidenceScore} < ${threshold}. Escalating to human.`);

      conversation.needsHumanIntervention = true;
      if (typeof conversation.save === 'function') {
        await Promise.resolve(conversation.save()).catch(() => { });
      }

      this.socketGateway.emitToWorkspace(workspaceId, 'escalation.alert', {
        messageId: conversation._id.toString(),
        conversationId: conversation._id.toString(),
        sentiment: 'urgent',
        body: `Low confidence AI match (${((ragResult.confidenceScore || 0) * 100).toFixed(0)}%). Live agent required for: "${userQuery}"`,
        timestamp: new Date(),
      });

      // Dispatch: human.handover
      this.dispatcher.dispatchEvent(workspaceId, 'human.handover', {
        reason: 'low_confidence',
        triggeredBy: 'auto_reply',
        confidenceScore: ragResult.confidenceScore,
        threshold,
        query: userQuery,
        contact: { id: contact._id.toString(), phone: contact.phone, name: contact.name },
        conversation: { id: conversation._id.toString(), sentiment: 'urgent' },
      }).catch((err) => this.logger.error(`[InboundMessage] Dispatcher (human.handover) error: ${err.message}`));
    }
  }

  /**
   * Alias for backwards compatibility with tests and callers
   */
  async evaluateAndExecuteAutoReply(
    workspace: WorkspaceDocument,
    conversation: ConversationDocument,
    contact: ContactDocument,
    userQuery: string,
  ): Promise<void> {
    return this.runAutoReply(workspace, conversation, contact, userQuery);
  }
}
