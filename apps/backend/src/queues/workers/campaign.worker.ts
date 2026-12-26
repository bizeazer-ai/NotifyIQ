import { Injectable, OnModuleInit, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { QueueService, QueueName, UnifiedWorker } from '../queue.service.js';
import crypto from 'crypto';
import { RedisService } from '../../common/services/redis.service.js';
import { Workspace, WorkspaceDocument } from '../../database/schemas/workspace.schema.js';
import { Contact, ContactDocument } from '../../database/schemas/contact.schema.js';
import { Conversation, ConversationDocument } from '../../database/schemas/conversation.schema.js';
import { Message, MessageDocument } from '../../database/schemas/message.schema.js';
import { Campaign, CampaignDocument, ICampaignWhatsappFlowConfig } from '../../database/schemas/campaign.schema.js';
import { decrypt } from '../../lib/utils/encryption.js';
import { SocketGateway } from '../../socket/socket.gateway.js';
import { SubscriptionLockService, PlatformFeature } from '../../common/services/subscription-lock.service.js';
import { CampaignFlowService } from '../../flows/campaign-flow.service.js';
import { WhatsappFlowsService } from '../../whatsapp-flows/whatsapp-flows.service.js';
import { ExecutionTraceService } from '../../execution-traces/execution-trace.service.js';
import { env } from 'process';

interface CampaignJobData {
  campaignId: string;
  workspaceId: string;
  templateName?: string;
  name?: string;
  contactIds: string[];
  languageCode?: string;
  templateParameters?: {
    headerUrl?: string;
    bodyParams?: string[];
    buttonParams?: string[];
  };
  campaignMode?: 'broadcast' | 'blast' | 'template' | 'conversational_flow' | 'whatsapp_flow';
  flowId?: string | null;
  flow?: any;
  whatsappFlowId?: string | null;
  whatsappFlowDispatchType?: 'interactive' | 'template';
  whatsappFlowConfig?: ICampaignWhatsappFlowConfig | null;
  externalContext?: Record<string, any>;
  recipientVariables?: Record<string, Record<string, any>>;
  targetWebhookIds?: string[];
  externalWebhookUrls?: string[];
  webhookTargets?: any[];
}

@Injectable()
export class CampaignWorker implements OnModuleInit, OnModuleDestroy {
  private worker: UnifiedWorker;

  constructor(
    private readonly queueService: QueueService,
    private readonly redisService: RedisService,
    private readonly socketGateway: SocketGateway,
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @Optional() @InjectModel(Campaign.name) private readonly campaignModel?: Model<CampaignDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly campaignFlowService?: CampaignFlowService,
    @Optional() private readonly whatsappFlowsService?: WhatsappFlowsService,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) { }

  onModuleInit() {
    this.worker = this.queueService.createWorker(
      QueueName.CAMPAIGN,
      async (job: any) => {
        const jobData = job.data as CampaignJobData;
        const executeCampaign = async () => {
        const { campaignId, workspaceId, templateName, contactIds, languageCode, templateParameters } = jobData;
        console.log(`[CampaignWorker] Executing campaign ${campaignId} for ${contactIds.length} contacts...`);

        if (this.subscriptionLockService) {
          await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.BROADCASTING);
        }

        // 1. Fetch Workspace & Decrypt WABA Access Token
        const workspace = await this.workspaceModel.findById(workspaceId);
        if (!workspace || !workspace.waba) {
          throw new Error(`Workspace ${workspaceId} WABA credentials are missing`);
        }

        let decryptedToken = '';
        try {
          if (workspace.waba.accessToken?.includes(':')) {
            decryptedToken = decrypt(workspace.waba.accessToken);
          } else {
            decryptedToken = process.env.META_ACCESS_TOKEN || "";
          }
        } catch (err: any) {
          console.error(err);
          if (process.env.MOCK_SERVICES == 'true')
            decryptedToken = process.env.META_ACCESS_TOKEN || ""
          else
            throw new Error(`Failed to decrypt WABA access token for workspace ${workspaceId}: ${err.message}`);
        }

        if (!decryptedToken) {
          throw new Error(`Workspace ${workspaceId} decrypted WABA access token is empty or invalid`);
        }

        const phoneNumberId = workspace.waba.phoneNumberId;
        if (!phoneNumberId) {
          throw new Error(`Workspace ${workspaceId} WABA phone number ID is missing`);
        }
        const businessAccountId = workspace.waba.businessAccountId;
        const isMock = process.env.MOCK_SERVICES === 'true';

        let successCount = 0;
        let skipCount = 0;

        const typedJobData = job.data as CampaignJobData;
        let campaignDoc: CampaignDocument | null = null;
        if (this.campaignModel && campaignId && /^[0-9a-fA-F]{24}$/.test(campaignId)) {
          campaignDoc = await this.campaignModel.findById(campaignId).exec();
          if (campaignDoc?.status === 'cancelled') {
            console.log(`[CampaignWorker] Campaign ${campaignId} was already cancelled. Aborting job.`);
            return { campaignId, cancelled: true, successCount: 0, skipCount: 0 };
          }
        }

        const isCancelledNow = async (): Promise<boolean> => {
          if (!this.campaignModel || !campaignId || !/^[0-9a-fA-F]{24}$/.test(campaignId)) {
            return false;
          }
          const query: any = this.campaignModel.findById(campaignId);
          const latest =
            typeof query?.select === 'function'
              ? await query.select('status').lean()
              : typeof query?.exec === 'function'
                ? await query.exec()
                : await query;
          return latest?.status === 'cancelled';
        };

        const findScopedContact = async (contactId: string): Promise<ContactDocument | null> => {
          const contact =
            typeof (this.contactModel as any).findOne === 'function'
              ? await (this.contactModel as any).findOne({ _id: contactId, workspaceId })
              : await this.contactModel.findById(contactId);
          if (!contact) return null;
          if ((contact as any).workspaceId && String((contact as any).workspaceId) !== String(workspaceId)) {
            return null;
          }
          return contact;
        };

        const mergedTargetWebhookIds = Array.from(
          new Set(
            [
              ...(campaignDoc?.targetWebhookIds || []),
              ...(typedJobData.targetWebhookIds || []),
            ].filter(Boolean),
          ),
        );
        const mergedExternalWebhookUrls = Array.from(
          new Set(
            [
              ...(campaignDoc?.externalWebhookUrls || []),
              ...(typedJobData.externalWebhookUrls || []),
            ].filter(Boolean),
          ),
        );
        const mergedWebhookTargets =
          (typedJobData.webhookTargets && typedJobData.webhookTargets.length > 0
            ? typedJobData.webhookTargets
            : campaignDoc?.webhookTargets) || [];

        const baseExternalContext = {
          ...(campaignDoc?.externalContext || {}),
          ...(typedJobData.externalContext || {}),
        };

        // Check if campaign is configured for WhatsApp Flow Form dispatch
        const resolvedWhatsappFlowId =
          typedJobData.whatsappFlowId ||
          (campaignDoc?.whatsappFlowId ? String(campaignDoc.whatsappFlowId) : null);

        const isWhatsappFlow =
          typedJobData.campaignMode === 'whatsapp_flow' ||
          campaignDoc?.campaignMode === 'whatsapp_flow' ||
          Boolean(resolvedWhatsappFlowId);

        if (isWhatsappFlow) {
          if (!this.whatsappFlowsService) {
            throw new Error('WhatsappFlowsService is unavailable for whatsapp_flow campaign');
          }
          if (!resolvedWhatsappFlowId) {
            throw new Error(`whatsappFlowId is missing for whatsapp_flow campaign ${campaignId}`);
          }

          const flowConfig: ICampaignWhatsappFlowConfig = {
            ...(campaignDoc?.whatsappFlowConfig || {}),
            ...(typedJobData.whatsappFlowConfig || {}),
          };

          const dispatchType: 'interactive' | 'template' =
            typedJobData.whatsappFlowDispatchType ||
            campaignDoc?.whatsappFlowDispatchType ||
            (flowConfig.templateName || templateName ? 'template' : 'interactive');

          let cancelledMidRun = false;
          for (const contactId of contactIds) {
            if (await isCancelledNow()) {
              cancelledMidRun = true;
              console.log(`[CampaignWorker] WhatsApp Flow Campaign ${campaignId} cancelled mid-batch after ${successCount} sent.`);
              break;
            }
            const contact = await findScopedContact(contactId);
            if (!contact || contact.optedOut || contact.deletionRequestedAt) {
              skipCount++;
              continue;
            }
            await this.enforceRateLimit(phoneNumberId);

            const cleanPhone = contact.phone.replace(/[\s+\-()]/g, '');
            const perRecipientVars =
              typedJobData.recipientVariables?.[contactId] ||
              typedJobData.recipientVariables?.[cleanPhone] ||
              {};
            const mergedRecipientContext = {
              ...baseExternalContext,
              ...perRecipientVars,
            };
            const mergedInitialData = {
              ...(flowConfig.initialData && typeof flowConfig.initialData === 'object'
                ? flowConfig.initialData
                : {}),
              ...baseExternalContext,
              ...perRecipientVars,
            };

            try {
              await this.whatsappFlowsService.dispatchFlow(workspaceId, resolvedWhatsappFlowId, {
                to: contact.phone,
                dispatchType,
                templateName: flowConfig.templateName || (dispatchType === 'template' ? templateName : undefined),
                languageCode: flowConfig.languageCode || languageCode || 'en_US',
                ctaText: flowConfig.ctaText,
                headerText: flowConfig.headerText,
                bodyText: flowConfig.bodyText,
                footerText: flowConfig.footerText,
                initialScreen: flowConfig.initialScreen,
                initialData: mergedInitialData,
                draftMode: flowConfig.draftMode,
                campaignId,
                externalContext: mergedRecipientContext,
                targetWebhookIds: mergedTargetWebhookIds,
                externalWebhookUrls: mergedExternalWebhookUrls,
                webhookTargets: mergedWebhookTargets,
              });
              successCount++;
            } catch (err: any) {
              console.error(
                `[CampaignWorker] WhatsApp Flow dispatch failed for contact ${contact.phone}:`,
                err.message,
              );
              skipCount++;
            }
          }

          if (this.campaignModel && campaignId && /^[0-9a-fA-F]{24}$/.test(campaignId)) {
            const finalStatus = cancelledMidRun
              ? 'cancelled'
              : successCount === 0 && skipCount > 0
                ? 'failed'
                : 'completed';
            await this.campaignModel.findByIdAndUpdate(campaignId, {
              status: finalStatus,
              sentCount: successCount,
              failedCount: skipCount,
              completedAt: new Date(),
            });

            this.socketGateway.emitToWorkspace(workspaceId, 'campaign:status', {
              campaignId,
              status: finalStatus,
              sentCount: successCount,
              failedCount: skipCount,
            });
          }

          console.log(
            `[CampaignWorker] WhatsApp Flow Campaign ${campaignId} dispatched: ${successCount} sent, ${skipCount} skipped.`,
          );
          return {
            campaignId,
            successCount,
            skipCount,
            mode: 'whatsapp_flow',
          };
        }

        // Check if campaign is configured for Conversational Multi-Step Flow (inline or attached flowId)
        const isConversational =
          typedJobData.campaignMode === 'conversational_flow' ||
          campaignDoc?.campaignMode === 'conversational_flow' ||
          Boolean(typedJobData.flowId) ||
          Boolean(campaignDoc?.flowId);

        if (isConversational && this.campaignFlowService) {
          const flowCampaign: any = campaignDoc || {
            _id: campaignId,
            workspaceId,
            name: typedJobData.name || `Campaign ${campaignId}`,
            campaignMode: 'conversational_flow',
            languageCode: languageCode || 'en_US',
            flowId: typedJobData.flowId || null,
            flow: typedJobData.flow,
            externalContext: typedJobData.externalContext || {},
            targetWebhookIds: typedJobData.targetWebhookIds || [],
            externalWebhookUrls: typedJobData.externalWebhookUrls || [],
            webhookTargets: typedJobData.webhookTargets || [],
          };

          let cancelledMidRun = false;
          for (const contactId of contactIds) {
            if (await isCancelledNow()) {
              cancelledMidRun = true;
              console.log(`[CampaignWorker] WhatsApp Flow Campaign ${campaignId} cancelled mid-batch after ${successCount} sent.`);
              break;
            }
            const contact = await findScopedContact(contactId);
            if (!contact || contact.optedOut || contact.deletionRequestedAt) {
              skipCount++;
              continue;
            }
            await this.enforceRateLimit(phoneNumberId);

            const cleanPhone = contact.phone.replace(/[\s+\-()]/g, '');
            const perRecipientVars =
              typedJobData.recipientVariables?.[contactId] ||
              typedJobData.recipientVariables?.[cleanPhone] ||
              {};
            const mergedRecipientContext = {
              ...baseExternalContext,
              ...perRecipientVars,
            };

            const session =
              Object.keys(mergedRecipientContext).length > 0
                ? await this.campaignFlowService.startFlowForRecipient(
                    workspaceId,
                    flowCampaign,
                    contact.phone,
                    contact.name || undefined,
                    mergedRecipientContext,
                  )
                : await this.campaignFlowService.startFlowForRecipient(
                    workspaceId,
                    flowCampaign,
                    contact.phone,
                    contact.name || undefined,
                  );

            if (session) {
              successCount++;
            } else {
              skipCount++;
            }
          }

          if (this.campaignModel && campaignId && /^[0-9a-fA-F]{24}$/.test(campaignId)) {
            await this.campaignModel.findByIdAndUpdate(campaignId, {
              sentCount: successCount,
              failedCount: skipCount,
              ...(cancelledMidRun
                ? { status: 'cancelled', completedAt: new Date() }
                : successCount === 0
                  ? { status: 'failed', completedAt: new Date() }
                  : {}),
            });
          }

          console.log(
            `[CampaignWorker] Conversational Flow Campaign ${campaignId} dispatched: ${successCount} started, ${skipCount} skipped.`,
          );
          return { successCount, skipCount, mode: 'conversational_flow' };
        }

        // 1b. Resolve template's original registered language and components from Meta
        let originalLanguageCode = languageCode && languageCode !== 'en' ? languageCode : 'en_US';
        let templateBodyText = '';
        let flowButtonMeta: { index: number; flowId?: string } | null = null;
        if (!isMock && businessAccountId) {
          try {
            const tplLookupUrl = `https://graph.facebook.com/v20.0/${businessAccountId}/message_templates?name=${templateName}`;
            const tplRes = await fetch(tplLookupUrl, {
              headers: { Authorization: `Bearer ${decryptedToken}` },
            });
            const tplData = (await tplRes.json()) as any;
            if (tplRes.ok && tplData.data && tplData.data.length > 0) {
              const matchedTpl = tplData.data.find((t: any) => t.name === templateName);
              if (matchedTpl?.language) {
                originalLanguageCode = matchedTpl.language;
                console.log(`[CampaignWorker] Resolved template '${templateName}' original language: '${originalLanguageCode}'`);
              }
              const bodyComp = matchedTpl?.components?.find((c: any) => c.type === 'BODY');
              if (bodyComp?.text) {
                templateBodyText = bodyComp.text;
              }
              const buttonsComp = matchedTpl?.components?.find((c: any) => c.type === 'BUTTONS');
              if (Array.isArray(buttonsComp?.buttons)) {
                const idx = buttonsComp.buttons.findIndex((b: any) => b.type === 'FLOW');
                if (idx >= 0) {
                  flowButtonMeta = {
                    index: idx,
                    flowId: buttonsComp.buttons[idx]?.flow_id,
                  };
                }
              }
            }
          } catch (err: any) {
            console.warn(`[CampaignWorker] Unable to fetch template language details from Meta: ${err.message}`);
          }
        }

        // 2. Loop through contact list sequentially to enforce rate-limiting
        let broadcastCancelledMidRun = false;
        for (const contactId of contactIds) {
          if (await isCancelledNow()) {
            broadcastCancelledMidRun = true;
            console.log(`[CampaignWorker] Broadcast Campaign ${campaignId} cancelled mid-batch after ${successCount} sent.`);
            break;
          }
          const contact = await findScopedContact(contactId);

          // Skip if contact opted out or deletion is pending (DPDP Compliance check)
          if (!contact || contact.optedOut || contact.deletionRequestedAt) {
            skipCount++;
            continue;
          }

          // 3. Enforce 80 msg/sec rate limiting per sender phone number using Redis Token Bucket
          await this.enforceRateLimit(phoneNumberId);

          // Find or create conversation thread
          let conversation = await this.conversationModel.findOne({
            workspaceId,
            contactId: contact._id.toString(),
            phoneNumberId,
          });

          if (!conversation) {
            conversation = await this.conversationModel.create({
              workspaceId,
              contactId: contact._id.toString(),
              phoneNumberId,
              lastMessageAt: new Date(),
              sentiment: 'neutral',
            });
          }

          let waMessageId = '';

          // 3b. Build Meta components and resolved body text
          const metaComponents: any[] = [];
          if (templateParameters?.headerUrl) {
            metaComponents.push({
              type: 'header',
              parameters: [{ type: 'image', image: { link: templateParameters.headerUrl } }],
            });
          }

          let resolvedBody = templateBodyText;
          if (templateParameters?.bodyParams && templateParameters.bodyParams.length > 0) {
            const cleanPhone = contact.phone.replace(/[\s+\-()]/g, '');
            const mergedVars = {
              ...(campaignDoc?.externalContext || {}),
              ...(typedJobData.externalContext || {}),
              ...(typedJobData.recipientVariables?.[contactId] || {}),
              ...(typedJobData.recipientVariables?.[cleanPhone] || {}),
            };
            const bodyParams = templateParameters.bodyParams.map((p, idx) => {
              let val = String(p)
                .replace(/\{\{name\}\}/gi, contact.name || 'Customer')
                .replace(/\{\{phone\}\}/gi, contact.phone)
                .replace(/\{\{(?:vars|trigger|external)\.([a-zA-Z0-9_.-]+)\}\}/g, (_m, key) => {
                  const found = key
                    .split('.')
                    .reduce((acc: any, part: string) => (acc && acc[part] !== undefined ? acc[part] : undefined), mergedVars);
                  return found !== undefined && found !== null ? String(found) : '';
                });
              if (resolvedBody) {
                resolvedBody = resolvedBody.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), val);
              }
              return { type: 'text', text: val };
            });

            metaComponents.push({
              type: 'body',
              parameters: bodyParams,
            });
          }

          // Inject per-recipient flow_token button component when template contains a FLOW CTA
          if (flowButtonMeta && this.whatsappFlowsService) {
            try {
              const cleanPhone = contact.phone.replace(/[\s+\-()]/g, '');
              const perRecipientVars =
                typedJobData.recipientVariables?.[contactId] ||
                typedJobData.recipientVariables?.[cleanPhone] ||
                {};
              const mergedRecipientContext = {
                ...baseExternalContext,
                ...perRecipientVars,
              };
              const dispatch = await this.whatsappFlowsService.createDispatchToken({
                workspaceId,
                metaFlowId: flowButtonMeta.flowId || 'template_flow',
                contactId: contact._id.toString(),
                contactPhone: contact.phone,
                conversationId: conversation._id.toString(),
                campaignId,
                dispatchType: 'template',
                ...(Object.keys(mergedRecipientContext).length > 0
                  ? { externalContext: mergedRecipientContext, initialData: mergedRecipientContext }
                  : {}),
                ...(mergedTargetWebhookIds.length > 0 ? { targetWebhookIds: mergedTargetWebhookIds } : {}),
                ...(mergedExternalWebhookUrls.length > 0 ? { externalWebhookUrls: mergedExternalWebhookUrls } : {}),
                ...(mergedWebhookTargets.length > 0 ? { webhookTargets: mergedWebhookTargets } : {}),
              });
              metaComponents.push({
                type: 'button',
                sub_type: 'flow',
                index: String(flowButtonMeta.index),
                parameters: [
                  {
                    type: 'action',
                    action: {
                      flow_token: dispatch.flowToken,
                    },
                  },
                ],
              });
            } catch (flowTokErr: any) {
              console.warn(`[CampaignWorker] Failed generating per-recipient flow_token: ${flowTokErr.message}`);
            }
          }

          // 4. Dispatch template message via Meta Cloud API using original language
          if (!isMock) {
            try {
              const metaUrl = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;
              const response = await fetch(metaUrl, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${decryptedToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: contact.phone.replace('+', ''),
                  type: 'template',
                  template: {
                    name: templateName,
                    language: {
                      code: originalLanguageCode,
                    },
                    ...(metaComponents.length > 0 ? { components: metaComponents } : {}),
                  },
                }),
              });

              const data = await response.json() as any;

              if (response.ok && data.messages?.[0]?.id) {
                waMessageId = data.messages[0].id;
                successCount++;
              } else {
                console.error(`[CampaignWorker] Meta dispatch failed for contact ${contact.phone}:`, data);
                waMessageId = `failed_${Date.now()}`;
              }

            } catch (err: any) {
              console.error(`[CampaignWorker] Meta API error for contact ${contact.phone}:`, err.message);
              waMessageId = `failed_${Date.now()}`;
            }
          } else {
            // Simulated success
            waMessageId = `wamid.mock_campaign_${campaignId}_${crypto.randomBytes(8).toString('hex')}`;
            successCount++;
          }

          // 5. Create Message Record with resolved text & header mediaUrl
          const messageRecord = await this.messageModel.create({
            workspaceId,
            conversationId: conversation._id.toString(),
            waMessageId,
            direction: 'outbound',
            type: 'template',
            status: waMessageId.startsWith('failed') ? 'failed' : 'sent',
            body: resolvedBody || `[Template: ${templateName}]`,
            mediaUrl: templateParameters?.headerUrl || null,
          });

          // 6. Notify active client panels
          this.socketGateway.emitToWorkspace(workspaceId, 'message.sent', {
            message: messageRecord,
            contact,
            conversation,
          });
        }

        if (this.campaignModel && campaignId && /^[0-9a-fA-F]{24}$/.test(campaignId)) {
          const finalBroadcastStatus = broadcastCancelledMidRun ? 'cancelled' : 'completed';
          await this.campaignModel.findByIdAndUpdate(campaignId, {
            status: finalBroadcastStatus,
            sentCount: successCount,
            failedCount: skipCount,
            completedAt: new Date(),
          });

          this.socketGateway.emitToWorkspace(workspaceId, 'campaign:status', {
            campaignId,
            status: finalBroadcastStatus,
            sentCount: successCount,
            failedCount: skipCount,
          });
        }

        console.log(`[CampaignWorker] Campaign ${campaignId} execution complete. Sent: ${successCount}, Skipped: ${skipCount}`);

        const result = {
          campaignId,
          successCount,
          skipCount,
        };
        await this.traceService?.recordStep({
          stage: 'campaign_complete',
          name: `Campaign Execution Summary (${jobData.campaignMode || 'broadcast'})`,
          component: 'CampaignWorker',
          status: skipCount > 0 && successCount === 0 ? 'failed' : skipCount > 0 ? 'warning' : 'success',
          summary: `Sent ${successCount}, Skipped/Failed ${skipCount} (of ${contactIds.length})`,
          input: { campaignId, campaignMode: jobData.campaignMode || 'broadcast', targetCount: contactIds.length },
          output: result,
        });

        return result;
        };

        if (!this.traceService) {
          return executeCampaign();
        }
        return this.traceService.withTrace(
          {
            category: 'campaign',
            operation: `campaign.${jobData.campaignMode || 'broadcast'}`,
            title: `Campaign "${jobData.name || jobData.templateName || jobData.campaignId}" (${jobData.contactIds?.length || 0} recipients)`,
            workspaceId: jobData.workspaceId,
            campaignId: jobData.campaignId,
            source: 'campaign_worker',
            requestPayload: {
              campaignId: jobData.campaignId,
              campaignMode: jobData.campaignMode,
              templateName: jobData.templateName,
              recipientCount: jobData.contactIds?.length || 0,
            },
            tags: ['campaign', jobData.campaignMode || 'broadcast'],
          },
          async () => executeCampaign(),
        );
      },
      {
        concurrency: 5, // process up to 5 campaigns in parallel
      },
    );

    this.worker.on('completed', (job) => {
      console.log(`[CampaignWorker] Job ${job.id} execution finished successfully`);
    });

    this.worker.on('failed', (job, err) => {
      console.error(`[CampaignWorker] Job ${job?.id} execution failed:`, err.message);
    });
  }

  /**
   * Implements a Redis Token Bucket rate limiting scheme to guarantee we do not exceed 80 msg/sec.
   * Capacity: 80 tokens, Refill Rate: 80 tokens/sec (1 token every 12.5 milliseconds)
   */
  private async enforceRateLimit(phoneNumberId: string): Promise<void> {
    const redis = this.redisService.getClient();
    const bucketKey = `waba:rate_limit:bucket:${phoneNumberId}`;
    const lastRefillKey = `waba:rate_limit:refill:${phoneNumberId}`;
    const limit = 80;
    const intervalMs = 1000;

    // LUA script to handle atomic Token Bucket evaluation
    const rateLimitScript = `
      local bucketKey = KEYS[1]
      local lastRefillKey = KEYS[2]
      local limit = tonumber(ARGV[1])
      local interval = tonumber(ARGV[2])
      local now = tonumber(ARGV[3])
      
      local tokens = tonumber(redis.call('get', bucketKey) or limit)
      local lastRefill = tonumber(redis.call('get', lastRefillKey) or now)
      
      -- Calculate elapsed time and add tokens
      local elapsed = now - lastRefill
      local tokensToAdd = math.floor(elapsed * (limit / interval))
      
      if tokensToAdd > 0 then
        tokens = math.min(limit, tokens + tokensToAdd)
        redis.call('set', lastRefillKey, now)
      end
      
      if tokens > 0 then
        redis.call('set', bucketKey, tokens - 1)
        return 1 -- Allow request
      else
        return 0 -- Rate limited
      end
    `;

    let allowed = 0;
    let attempts = 0;

    while (allowed === 0) {
      const now = Date.now();

      // Execute the Lua script atomically on Redis
      allowed = await redis.eval(
        rateLimitScript,
        2,
        bucketKey,
        lastRefillKey,
        limit.toString(),
        intervalMs.toString(),
        now.toString()
      ) as number;

      if (allowed === 0) {
        attempts++;
        // Backoff slightly before trying again
        const sleepMs = attempts > 5 ? 50 : 12; // Sleep roughly 12.5ms (1 token generation time)
        await new Promise((resolve) => setTimeout(resolve, sleepMs));
      }
    }
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
      console.log('[CampaignWorker] Closed connection');
    }
  }
}
