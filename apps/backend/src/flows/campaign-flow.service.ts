import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  CampaignFlowSession,
  CampaignFlowSessionDocument,
  ICollectedAnswer,
  IStepHistoryItem,
} from '../database/schemas/campaign-flow-session.schema.js';
import {
  Campaign,
  CampaignDocument,
  IFlowStep,
  IFlowTransition,
} from '../database/schemas/campaign.schema.js';
import {
  ExtractedLead,
  ExtractedLeadDocument,
} from '../database/schemas/extracted-lead.schema.js';
import { Contact, ContactDocument } from '../database/schemas/contact.schema.js';
import { MessagesService } from '../messages/messages.service.js';
import { SocketGateway } from '../socket/socket.gateway.js';
import { RedisService } from '../common/services/redis.service.js';

@Injectable()
export class CampaignFlowService {
  private readonly logger = new Logger(CampaignFlowService.name);
  private readonly inMemoryLocks = new Set<string>();

  constructor(
    @InjectModel(CampaignFlowSession.name)
    private readonly sessionModel: Model<CampaignFlowSessionDocument>,
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<CampaignDocument>,
    @InjectModel(ExtractedLead.name)
    private readonly leadModel: Model<ExtractedLeadDocument>,
    @InjectModel(Contact.name)
    private readonly contactModel: Model<ContactDocument>,
    private readonly messagesService: MessagesService,
    private readonly socketGateway: SocketGateway,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  /**
   * Acquire a distributed/local mutex lock per recipient to prevent race conditions during rapid inbound bursts
   */
  private async acquireSessionLock(lockKey: string, ttlMs: number = 4000): Promise<boolean> {
    if (this.redisService) {
      try {
        const client = this.redisService.getClient();
        const res = await client.set(lockKey, 'locked', 'PX', ttlMs, 'NX');
        if (res === 'OK') return true;
        if (res === null) return false;
      } catch (err: any) {
        this.logger.debug(`[CampaignFlowService] Redis lock fallback: ${err.message}`);
      }
    }

    if (this.inMemoryLocks.has(lockKey)) {
      return false;
    }
    this.inMemoryLocks.add(lockKey);
    setTimeout(() => {
      this.inMemoryLocks.delete(lockKey);
    }, ttlMs);
    return true;
  }

  private async releaseSessionLock(lockKey: string): Promise<void> {
    if (this.redisService) {
      try {
        await this.redisService.getClient().del(lockKey);
      } catch {
        // ignore
      }
    }
    this.inMemoryLocks.delete(lockKey);
  }

  /**
   * Starts a conversational multi-step flow for a recipient
   */
  async startFlowForRecipient(
    workspaceId: string,
    campaign: CampaignDocument | any,
    recipientPhone: string,
    recipientName?: string,
  ): Promise<CampaignFlowSessionDocument | null> {
    if (!campaign?.flow?.startStepId || !Array.isArray(campaign?.flow?.steps) || campaign.flow.steps.length === 0) {
      this.logger.warn(`[CampaignFlowService] Campaign ${campaign?._id} has no valid flow definition.`);
      return null;
    }

    const cleanPhone = recipientPhone.replace(/[\s+\-()]/g, '');
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const startStep = campaign.flow.steps.find((s: IFlowStep) => s.id === campaign.flow!.startStepId);
    if (!startStep) {
      this.logger.warn(
        `[CampaignFlowService] Start step ${campaign.flow.startStepId} not found in campaign ${campaign._id}.`,
      );
      return null;
    }

    const timeoutHours = campaign.flow.timeoutHours || 24;
    const expiresAt = new Date(Date.now() + timeoutHours * 3600 * 1000);

    // Close any existing active session for this contact in the workspace
    await this.sessionModel.updateMany(
      {
        workspaceId,
        contactPhone: { $regex: `${last10}$` },
        status: 'active',
      },
      { $set: { status: 'cancelled' } },
    );

    // Resolve template components for the initial step
    const resolvedComponents = this.resolveFlowComponents(
      startStep.components || [],
      recipientName,
      {},
      startStep.variableMappings,
    );

    let wamid = `wamid.mock_flow_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    try {
      const sentMsg = await this.messagesService.sendTemplateMessage(workspaceId, {
        to: cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone}`,
        templateName: startStep.templateName,
        languageCode: startStep.languageCode || campaign.languageCode || 'en_US',
        components: resolvedComponents,
      });

      if (sentMsg?.waMessageId) {
        wamid = sentMsg.waMessageId;
      }
    } catch (err: any) {
      this.logger.error(
        `[CampaignFlowService] Failed to send initial step to ${cleanPhone}: ${err.message}`,
      );
      return null;
    }

    const session = await this.sessionModel.create({
      campaignId: campaign._id,
      workspaceId,
      contactPhone: cleanPhone,
      contactName: recipientName,
      currentStepId: startStep.id,
      status: 'active',
      collectedAnswers: {},
      stepHistory: [
        {
          stepId: startStep.id,
          templateName: startStep.templateName,
          wamid,
          sentAt: new Date(),
        },
      ],
      lastActivityAt: new Date(),
      expiresAt,
    });

    this.socketGateway.emitToWorkspace(workspaceId, 'campaign:progress', {
      campaignId: campaign._id.toString(),
      contactPhone: cleanPhone,
      stepId: startStep.id,
    });

    this.logger.log(
      `[CampaignFlowService] Started flow session for ${cleanPhone} on step "${startStep.title}" (wamid: ${wamid})`,
    );
    return session;
  }

  /**
   * Handles inbound WhatsApp messages & button replies for active flow sessions.
   * Returns true if handled by an active campaign flow (suppressing generic AI reply), false otherwise.
   */
  async handleFlowInboundReply(
    workspaceId: string,
    contactPhone: string,
    inboundText: string,
    buttonId?: string,
  ): Promise<boolean> {
    const cleanPhone = contactPhone.replace(/[\s+\-()]/g, '');
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const lockKey = `lock:flow:${workspaceId}:${cleanPhone}`;

    const acquired = await this.acquireSessionLock(lockKey, 4000);
    if (!acquired) {
      this.logger.warn(
        `[CampaignFlowService] Concurrency burst collision for ${cleanPhone}. Suppressing duplicate execution.`,
      );
      return true; // Return true to cleanly suppress duplicate execution and generic AI reply
    }

    try {
      const phoneVariants = [
        cleanPhone,
        `+${cleanPhone}`,
        cleanPhone.startsWith('91') ? cleanPhone.slice(2) : `91${cleanPhone}`,
        cleanPhone.startsWith('+91') ? cleanPhone.slice(3) : `+91${cleanPhone}`,
        cleanPhone.replace(/^0+/, ''),
      ];

      // 1. Look up active flow session for contact in this workspace
      let session = await this.sessionModel
        .findOne({
          workspaceId,
          $or: [
            { contactPhone: { $in: phoneVariants } },
            { contactPhone: { $regex: `${last10}$` } },
          ],
          status: 'active',
        })
        .sort({ createdAt: -1 });

      if (!session) {
        return false;
      }

      // Check if session has timed out (Defect #2: send expiry notice and suppress generic AI chatbot)
      if (session.expiresAt && session.expiresAt < new Date()) {
        session.status = 'timed_out';
        await session.save();
        this.logger.log(
          `[CampaignFlowService] Session for ${cleanPhone} timed out. Sending expiry notice and suppressing generic auto-reply.`,
        );
        try {
          await this.messagesService.sendTextMessage(workspaceId, {
            to: cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone}`,
            body: 'This questionnaire has expired. Reply START for general support.',
          });
        } catch (err: any) {
          this.logger.debug(`[CampaignFlowService] Could not send expiry notice: ${err.message}`);
        }
        return true; // Return true to cleanly suppress generic AI auto-reply
      }

      const campaign = await this.campaignModel.findById(session.campaignId);
      if (!campaign || !campaign.flow) {
        session.status = 'cancelled';
        await session.save();
        return true; // Suppress generic AI reply since message belonged to an orphaned campaign flow
      }

      if (campaign.status === 'paused' || campaign.status === 'failed') {
        return true; // Suppress generic AI reply while campaign is paused or failed
      }

    const currentIndex = campaign.flow.steps.findIndex((s: IFlowStep) => s.id === session.currentStepId);
    const currentStep = currentIndex !== -1 ? campaign.flow.steps[currentIndex] : undefined;

    if (!currentStep) {
      session.status = 'completed';
      session.lastActivityAt = new Date();
      await session.save();
      return true;
    }

    const cleanReply = (inboundText || '').trim();
    const cleanButton = (buttonId || '').trim();

    // 2. Evaluate step transitions in priority order:
    //    button_click -> keyword_contains -> regex -> any_reply / default
    let matchedTransition: IFlowTransition | undefined;

    for (const trans of currentStep.transitions || []) {
      if (trans.conditionType === 'button_click') {
        const matchVal = (trans.matchValue || '').trim().toLowerCase();
        if (
          (cleanButton && cleanButton.toLowerCase() === matchVal) ||
          (cleanReply && cleanReply.toLowerCase() === matchVal) ||
          (cleanReply && matchVal && cleanReply.toLowerCase().includes(matchVal)) ||
          (matchVal.length > 2 && cleanReply && matchVal.includes(cleanReply.toLowerCase())) ||
          (matchVal.length > 2 && cleanButton && matchVal.includes(cleanButton.toLowerCase()))
        ) {
          matchedTransition = trans;
          break;
        }
      } else if (trans.conditionType === 'keyword_contains') {
        const matchVal = (trans.matchValue || '').trim().toLowerCase();
        if (
          (cleanReply && matchVal && cleanReply.toLowerCase().includes(matchVal)) ||
          (cleanButton && matchVal && cleanButton.toLowerCase().includes(matchVal))
        ) {
          matchedTransition = trans;
          break;
        }
      } else if (trans.conditionType === 'regex') {
        try {
          const regex = new RegExp(trans.matchValue || '', 'i');
          if ((cleanReply && regex.test(cleanReply)) || (cleanButton && regex.test(cleanButton))) {
            matchedTransition = trans;
            break;
          }
        } catch {
          // invalid regex, continue
        }
      } else if (trans.conditionType === 'any_reply') {
        matchedTransition = trans;
        break;
      }
    }

    // Fallback to default or any_reply transition if no specific match
    if (!matchedTransition) {
      matchedTransition = currentStep.transitions?.find(
        (t: IFlowTransition) => t.conditionType === 'default' || t.conditionType === 'any_reply',
      );
    }

    // Forward sequence fallback: if single transition exists and targets next step
    if (!matchedTransition && currentStep.transitions?.length === 1 && currentStep.transitions[0].nextStepId) {
      matchedTransition = currentStep.transitions[0];
    }

    // 3. Record recipient answer
    const answerValue = cleanButton || cleanReply;
    if (!session.collectedAnswers) {
      session.collectedAnswers = {};
    }
    session.collectedAnswers[currentStep.id] = {
      stepId: currentStep.id,
      questionSnippet: currentStep.title,
      answer: answerValue,
      answeredAt: new Date(),
    };

    // Update stepHistory
    const lastHistory = session.stepHistory[session.stepHistory.length - 1];
    if (lastHistory && lastHistory.stepId === currentStep.id) {
      lastHistory.answeredAt = new Date();
      lastHistory.answerGiven = answerValue;
    }

    // 4. Update CRM ExtractedLead with question response & action tag
    try {
      const lead = await this.leadModel.findOne({
        workspaceId,
        contactPhone: { $regex: `${last10}$` },
      });
      if (lead) {
        if (!lead.questionResponses) {
          lead.questionResponses = [];
        }
        lead.questionResponses.push({
          campaignId: String(campaign._id),
          campaignName: `${campaign.name} (${currentStep.title})`,
          question: currentStep.title,
          response: answerValue,
          respondedAt: new Date(),
        });
        if (matchedTransition?.actionTag) {
          lead.category = matchedTransition.actionTag;
        }
        await lead.save();
      }
    } catch (leadErr: any) {
      this.logger.error(`[CampaignFlowService] Lead update error: ${leadErr.message}`);
    }

    // 5. Next Step determination
    let nextStepId = matchedTransition?.nextStepId;

    // Sequential questionnaire fallback:
    // If no transition matched OR matched transition has no nextStepId,
    // but there is a next step in the flow array (Step 1 -> Step 2 -> Step 3):
    if (!nextStepId && currentIndex !== -1 && currentIndex + 1 < campaign.flow.steps.length) {
      nextStepId = campaign.flow.steps[currentIndex + 1].id;
      this.logger.log(
        `[CampaignFlowService] Sequential auto-progression: advancing ${cleanPhone} to next step "${campaign.flow.steps[currentIndex + 1].title}"`,
      );
    }

    if (nextStepId) {
      const nextStep = campaign.flow.steps.find((s: IFlowStep) => s.id === nextStepId);
      if (nextStep) {
        const resolvedNextComponents = this.resolveFlowComponents(
          nextStep.components || [],
          session.contactName,
          session.collectedAnswers,
          nextStep.variableMappings,
        );

        let nextWamid = `wamid.flow_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        try {
          const nextSent = await this.messagesService.sendTemplateMessage(workspaceId, {
            to: cleanPhone.startsWith('+') ? cleanPhone : `+${cleanPhone}`,
            templateName: nextStep.templateName,
            languageCode: nextStep.languageCode || campaign.languageCode || 'en_US',
            components: resolvedNextComponents,
          });

          if (nextSent?.waMessageId) {
            nextWamid = nextSent.waMessageId;
          }

          session.currentStepId = nextStep.id;
          session.stepHistory.push({
            stepId: nextStep.id,
            templateName: nextStep.templateName,
            wamid: nextWamid,
            sentAt: new Date(),
          });
          session.lastActivityAt = new Date();
          await session.save();

          this.socketGateway.emitToWorkspace(workspaceId, 'campaign:progress', {
            campaignId: campaign._id.toString(),
            contactPhone: cleanPhone,
            stepId: nextStep.id,
          });

          this.logger.log(
            `[CampaignFlowService] Advanced ${cleanPhone} from "${currentStep.title}" -> "${nextStep.title}" (wamid: ${nextWamid})`,
          );
          return true;
        } catch (err: any) {
          this.logger.error(
            `[CampaignFlowService] Failed to dispatch next step "${nextStep.title}" to ${cleanPhone}: ${err.message}`,
          );
          return true; // Still suppress generic AI auto-reply
        }
      }
    }

    // Terminal state: Flow complete for this contact
    session.status = 'completed';
    session.lastActivityAt = new Date();
    await session.save();

    await this.campaignModel.findByIdAndUpdate(campaign._id, {
      $inc: { flowCompletedCount: 1, repliedCount: 1 },
    });

    // Check if ALL sessions for this campaign have completed
    const remainingActiveSessions = await this.sessionModel.countDocuments({
      campaignId: String(campaign._id) as any,
      status: 'active',
    });

    if (remainingActiveSessions === 0) {
      await this.campaignModel.findByIdAndUpdate(campaign._id, {
        status: 'completed',
        completedAt: new Date(),
      });

      this.socketGateway.emitToWorkspace(workspaceId, 'campaign:status', {
        campaignId: campaign._id.toString(),
        status: 'completed',
      });

      this.logger.log(
        `[CampaignFlowService] All contacts completed flow for campaign "${campaign.name}". Campaign marked as completed.`,
      );
    } else {
      this.socketGateway.emitToWorkspace(workspaceId, 'campaign:status', {
        campaignId: campaign._id.toString(),
        status: 'processing',
        remainingActiveSessions,
      });
    }

    this.logger.log(
      `[CampaignFlowService] Contact ${cleanPhone} completed full questionnaire flow on campaign "${campaign.name}"!`,
    );
    return true;
  } finally {
    await this.releaseSessionLock(lockKey);
  }
}

  /**
   * Universal Campaign Inbound Interception:
   * Prevents conflicts between all campaigns (conversational flows & blast/broadcast campaigns)
   * and generic AI auto-replies.
   *
   * If any campaign has targeted this contact:
   * 1. Active flow session -> progresses step via handleFlowInboundReply()
   * 2. Completed / timed_out flow session within last 48h -> acknowledges, updates CRM, returns true (suppresses AI)
   * 3. Active / Recent Broadcast campaign within last 48h -> records response, increments repliedCount, updates CRM, returns true (suppresses AI)
   */
  async handleCampaignInboundInterception(
    workspaceId: string,
    contactPhone: string,
    contactId?: string,
    messageBody?: string,
    buttonId?: string,
  ): Promise<boolean> {
    const cleanPhone = contactPhone.replace(/[\s+\-()]/g, '');
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    const cleanReply = (messageBody || '').trim();
    const cleanButton = (buttonId || '').trim();
    const answerValue = cleanButton || cleanReply;

    // 1. Check Active Flow Session
    const handledByActiveFlow = await this.handleFlowInboundReply(
      workspaceId,
      contactPhone,
      cleanReply,
      cleanButton || undefined,
    );
    if (handledByActiveFlow) {
      return true;
    }

    // 2. Check Recently Completed or Timed-out Flow Session (within 48h)
    const recentSession = await this.sessionModel
      .findOne({
        workspaceId,
        contactPhone: { $regex: `${last10}$` },
        status: { $in: ['completed', 'timed_out'] },
        updatedAt: { $gt: new Date(Date.now() - 48 * 3600 * 1000) },
      })
      .sort({ updatedAt: -1 });

    if (recentSession) {
      this.logger.log(
        `[CampaignFlowService] Inbound from ${cleanPhone} matches recent ${recentSession.status} flow session (${recentSession.campaignId}). Recording response and suppressing generic AI auto-reply.`,
      );
      await this.recordCampaignInboundToLead(
        workspaceId,
        last10,
        String(recentSession.campaignId),
        `Flow (${recentSession.status})`,
        answerValue,
      );
      return true;
    }

    // 3. Check Active or Recent Broadcast / Blast Campaign (within 48h)
    const contactQueryIds: string[] = [];
    if (contactId) {
      contactQueryIds.push(contactId);
    }

    try {
      const matchingContacts = await this.contactModel
        .find({
          workspaceId,
          phone: { $regex: `${last10}$` },
        })
        .select('_id')
        .lean();

      for (const mc of matchingContacts) {
        const strId = mc._id.toString();
        if (!contactQueryIds.includes(strId)) {
          contactQueryIds.push(strId);
        }
      }
    } catch (err: any) {
      this.logger.debug(`[CampaignFlowService] Contact lookup query error: ${err.message}`);
    }

    if (contactQueryIds.length > 0) {
      const recentBroadcastCampaign = await this.campaignModel
        .findOne({
          workspaceId,
          contactIds: { $in: contactQueryIds },
          status: { $in: ['processing', 'scheduled', 'completed'] },
          updatedAt: { $gt: new Date(Date.now() - 48 * 3600 * 1000) },
        })
        .sort({ updatedAt: -1 });

      if (recentBroadcastCampaign) {
        this.logger.log(
          `[CampaignFlowService] Contact ${cleanPhone} replied to broadcast campaign "${recentBroadcastCampaign.name}" (${recentBroadcastCampaign._id}). Intercepting response and suppressing generic AI auto-reply.`,
        );

        // Atomically increment repliedCount on the campaign
        await this.campaignModel.findByIdAndUpdate(recentBroadcastCampaign._id, {
          $inc: { repliedCount: 1 },
        });

        // Record response into CRM ExtractedLead
        await this.recordCampaignInboundToLead(
          workspaceId,
          last10,
          String(recentBroadcastCampaign._id),
          recentBroadcastCampaign.name,
          answerValue,
        );

        // Emit real-time campaign socket notification
        this.socketGateway.emitToWorkspace(workspaceId, 'campaign:replied', {
          campaignId: recentBroadcastCampaign._id.toString(),
          contactPhone: cleanPhone,
          response: answerValue,
          repliedAt: new Date(),
        });

        return true;
      }
    }

    return false;
  }

  /**
   * Helper to record inbound campaign reply in CRM ExtractedLead
   */
  private async recordCampaignInboundToLead(
    workspaceId: string,
    last10: string,
    campaignId: string,
    questionOrCampaignTitle: string,
    response: string,
  ): Promise<void> {
    try {
      const lead = await this.leadModel.findOne({
        workspaceId,
        contactPhone: { $regex: `${last10}$` },
      });
      if (lead) {
        if (!lead.questionResponses) {
          lead.questionResponses = [];
        }
        lead.questionResponses.push({
          campaignId,
          campaignName: questionOrCampaignTitle,
          question: questionOrCampaignTitle,
          response,
          respondedAt: new Date(),
        });
        await lead.save();
      }
    } catch (err: any) {
      this.logger.warn(`[CampaignFlowService] Failed to record lead response: ${err.message}`);
    }
  }

  /**
   * Resolves template parameters with customer name or previous answers from collectedAnswers
   * or builds parameters from variableMappings when components is empty.
   */
  resolveFlowComponents(
    components: any[] = [],
    contactName?: string,
    collectedAnswers: Record<string, any> = {},
    variableMappings?: Record<string, any>,
  ): any[] {
    const answerEntries = Object.entries(collectedAnswers);
    const lastAnswer = answerEntries.length > 0 ? answerEntries[answerEntries.length - 1][1]?.answer : undefined;

    // 1. If explicit components are provided, resolve placeholders within them
    if (Array.isArray(components) && components.length > 0) {
      return components.filter(Boolean).map((comp) => {
        if (comp?.type === 'body' && Array.isArray(comp?.parameters)) {
          const resolvedParams = comp.parameters.filter(Boolean).map((param: any, idx: number) => {
            if (param?.type === 'text') {
              let textVal = String(param.text || '').trim();

              const matchAnswerKey = textVal.match(/\{\{answers\.([a-zA-Z0-9_-]+)\}\}/);
              if (matchAnswerKey && matchAnswerKey[1]) {
                const stepId = matchAnswerKey[1];
                if (collectedAnswers[stepId]?.answer) {
                  textVal = String(collectedAnswers[stepId].answer).trim();
                } else if (lastAnswer) {
                  textVal = String(lastAnswer).trim();
                } else {
                  textVal = contactName || 'Customer';
                }
              } else if (textVal === '{{name}}' || textVal === '{{contact.name}}') {
                textVal = contactName || 'Customer';
              } else if (textVal.includes('{{answers') || textVal === '{{last_answer}}' || textVal === '') {
                textVal = lastAnswer ? String(lastAnswer).trim() : contactName || 'Customer';
              } else if (idx === 0 && (!textVal || textVal.toLowerCase().includes('default'))) {
                textVal = contactName || 'Customer';
              }

              textVal = textVal.replace(/[{}]/g, '').trim() || contactName || 'Customer';

              return { ...param, text: textVal };
            }
            return param;
          });
          return { ...comp, parameters: resolvedParams };
        }
        return comp;
      });
    }

    // 2. If components is empty but variableMappings is provided (e.g. { '1': '{{name}}', '2': '{{answers.step_1}}' })
    if (variableMappings && Object.keys(variableMappings).length > 0) {
      const sortedKeys = Object.keys(variableMappings).sort((a, b) => {
        const numA = parseInt(a, 10);
        const numB = parseInt(b, 10);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.localeCompare(b);
      });

      const parameters = sortedKeys.map((key) => {
        const rawVal = String(variableMappings[key] || '').trim();
        let textVal = rawVal;

        const matchAnswerKey = rawVal.match(/\{\{answers\.([a-zA-Z0-9_-]+)\}\}/);
        if (matchAnswerKey && matchAnswerKey[1]) {
          const stepId = matchAnswerKey[1];
          textVal = collectedAnswers[stepId]?.answer || lastAnswer || contactName || 'Customer';
        } else if (rawVal === '{{name}}' || rawVal === '{{contact.name}}') {
          textVal = contactName || 'Customer';
        } else if (rawVal === '{{last_answer}}') {
          textVal = lastAnswer || contactName || 'Customer';
        }

        textVal = String(textVal).replace(/[{}]/g, '').trim() || contactName || 'Customer';

        return {
          type: 'text',
          text: textVal,
        };
      });

      return [
        {
          type: 'body',
          parameters,
        },
      ];
    }

    return [];
  }

  /**
   * Calculates step-by-step funnel drop-off analytics for a flow campaign
   */
  async getFlowAnalytics(campaignId: string, workspaceId?: string): Promise<any> {
    const query: any = { _id: campaignId };
    if (workspaceId) {
      query.workspaceId = workspaceId;
    }
    const campaign = await this.campaignModel.findOne(query).lean();
    if (!campaign || !campaign.flow) {
      return { steps: [], completedCount: 0, totalStarted: 0, completionRate: 0 };
    }

    const sessions = await this.sessionModel
      .find({ campaignId: String(campaignId) as any })
      .lean();
    const totalStarted = sessions.length;
    const completedCount = sessions.filter((s) => s.status === 'completed').length;

    const stepStats = (campaign.flow.steps || []).map((step: IFlowStep, index: number) => {
      const reached = sessions.filter((s) => s.stepHistory.some((h) => h.stepId === step.id)).length;
      const answeredSessions = sessions.filter((s) => s.collectedAnswers && s.collectedAnswers[step.id]);
      const answeredCount = answeredSessions.length;

      const answersBreakdown: Record<string, number> = {};
      answeredSessions.forEach((s) => {
        const ans = s.collectedAnswers[step.id]?.answer || 'Other';
        answersBreakdown[ans] = (answersBreakdown[ans] || 0) + 1;
      });

      return {
        stepId: step.id,
        title: step.title,
        templateName: step.templateName,
        stepOrder: index + 1,
        reachedCount: reached,
        answeredCount,
        dropoffCount: reached - answeredCount,
        dropoffRate: reached > 0 ? Math.round(((reached - answeredCount) / reached) * 100) : 0,
        answersBreakdown,
      };
    });

    return {
      campaignId,
      campaignName: campaign.name,
      totalStarted,
      completedCount,
      completionRate: totalStarted > 0 ? Math.round((completedCount / totalStarted) * 100) : 0,
      steps: stepStats,
    };
  }

  /**
   * Look up active flow session for a contact
   */
  async getActiveSession(workspaceId: string, contactPhone: string): Promise<CampaignFlowSessionDocument | null> {
    const cleanPhone = contactPhone.replace(/[\s+\-()]/g, '');
    const last10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;
    return this.sessionModel
      .findOne({
        workspaceId,
        contactPhone: { $regex: `${last10}$` },
        status: 'active',
      })
      .exec();
  }

  /**
   * Cancel an active session
   */
  async cancelSession(sessionId: string, workspaceId: string): Promise<boolean> {
    const result = await this.sessionModel.updateOne(
      { _id: sessionId, workspaceId, status: 'active' },
      { $set: { status: 'cancelled', lastActivityAt: new Date() } },
    );
    return result.modifiedCount > 0;
  }
}
