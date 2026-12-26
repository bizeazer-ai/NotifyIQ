import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WorkspaceDocument } from '../../../database/schemas/workspace.schema.js';
import { Message, MessageDocument } from '../../../database/schemas/message.schema.js';
import { Contact, ContactDocument } from '../../../database/schemas/contact.schema.js';
import { SocketGateway } from '../../../socket/socket.gateway.js';
import { OutboundWebhookDispatcher } from '../../../outbound-webhooks/outbound-webhook.dispatcher.js';
import { ExecutionTraceService } from '../../../execution-traces/execution-trace.service.js';

/**
 * MessageStatusListener
 *
 * Handles the `statuses` array from a WhatsApp webhook change.value payload.
 * Responsible for:
 *   1. Update Message.status in MongoDB
 *   2. Emit real-time socket event (message.status_updated)
 *   3. Dispatch outbound webhook: message.status
 */
@Injectable()
export class MessageStatusListener {
  private readonly logger = new Logger(MessageStatusListener.name);

  constructor(
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(Contact.name) private readonly contactModel: Model<ContactDocument>,
    private readonly socketGateway: SocketGateway,
    private readonly dispatcher: OutboundWebhookDispatcher,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  /**
   * Handle the statuses array from a WhatsApp webhook change value.
   * Called by WebhookWorker for each workspace-matched change.
   */
  async handle(val: any, workspace: WorkspaceDocument): Promise<void> {
    if (!val.statuses || val.statuses.length === 0) return;

    const workspaceId = workspace._id.toString();

    for (const status of val.statuses) {
      await this.processStatus(status, workspaceId);
    }
  }

  private static readonly STATUS_RANK: Record<string, number> = {
    pending: 0,
    sent: 1,
    delivered: 2,
    read: 3,
  };

  private async processStatus(status: any, workspaceId: string): Promise<void> {
    const nextStatus = String(status.status || '').toLowerCase();
    const messageRecord = await this.messageModel.findOne({ waMessageId: status.id });
    if (!messageRecord) {
      await this.traceService?.recordStep({
        stage: 'message_status',
        name: 'Lookup Outbound Message by wamid',
        component: 'MessageStatusListener',
        status: 'skipped',
        summary: `Message ${status.id} not found in DB`,
        input: status,
        output: { found: false },
      });
      return;
    }

    const previousStatus = String(messageRecord.status || 'pending').toLowerCase();
    const prevRank = MessageStatusListener.STATUS_RANK[previousStatus] ?? -1;
    const nextRank = MessageStatusListener.STATUS_RANK[nextStatus] ?? -1;

    // Prevent stale out-of-order webhooks (e.g. 'sent' arriving after 'read') from regressing state
    const isFailedFromActive = nextStatus === 'failed' && (previousStatus === 'pending' || previousStatus === 'sent');
    const isForwardProgression = nextRank > prevRank && nextRank >= 0;

    if (!isForwardProgression && !isFailedFromActive) {
      await this.traceService?.recordStep({
        stage: 'message_status',
        name: `Ignore Stale Status (${previousStatus} -> ${nextStatus})`,
        component: 'MessageStatusListener',
        status: 'skipped',
        summary: `Ignored out-of-order status '${nextStatus}'; current status is '${previousStatus}'`,
        input: status,
        output: { messageId: messageRecord._id.toString(), previousStatus, ignoredStatus: nextStatus },
      });
      return;
    }

    const allowedPriorStatuses =
      nextStatus === 'failed'
        ? ['pending', 'sent']
        : Object.entries(MessageStatusListener.STATUS_RANK)
            .filter(([, rank]) => rank < nextRank)
            .map(([key]) => key);

    if (typeof (this.messageModel as any).findOneAndUpdate === 'function') {
      await (this.messageModel as any).findOneAndUpdate(
        { _id: messageRecord._id, status: { $in: allowedPriorStatuses } },
        { $set: { status: nextStatus } },
      );
    } else {
      messageRecord.status = nextStatus;
      await messageRecord.save();
    }

    await this.traceService?.updateTraceMeta(undefined, {
      actorPhone: status.recipient_id
        ? status.recipient_id.startsWith('+')
          ? status.recipient_id
          : `+${status.recipient_id}`
        : null,
      messageId: messageRecord._id.toString(),
      waMessageId: status.id,
      conversationId: (messageRecord as any).conversationId?.toString?.() || null,
      title: `Message Status: ${previousStatus} → ${status.status} (${status.id})`,
    });

    await this.traceService?.recordStep({
      stage: 'message_status',
      name: `Update Message Status (${previousStatus} → ${status.status})`,
      component: 'MessageStatusListener',
      status: status.status === 'failed' ? 'warning' : 'success',
      summary: `Updated ${messageRecord._id.toString()} from ${previousStatus} to ${status.status}`,
      input: status,
      output: {
        messageId: messageRecord._id.toString(),
        waMessageId: status.id,
        previousStatus,
        newStatus: status.status,
      },
    });

    // ── 1. Real-time socket emit ─────────────────────────────────────
    this.socketGateway.emitToWorkspace(workspaceId, 'message.status_updated', {
      messageId: messageRecord._id.toString(),
      waMessageId: status.id,
      status: status.status,
      previousStatus,
    });

    // ── 2. Resolve contact for enriched payload ──────────────────────
    let contact: ContactDocument | null = null;
    try {
      if (status.recipient_id) {
        const phone = status.recipient_id.startsWith('+') ? status.recipient_id : `+${status.recipient_id}`;
        contact = await this.contactModel.findOne({ workspaceId, phone });
      }
    } catch (_) {
      // Non-critical — proceed without contact enrichment
    }

    // ── 3. Dispatch outbound webhook: message.status ─────────────────
    this.dispatcher.dispatchEvent(workspaceId, 'message.status', {
      waMessageId: status.id,
      messageId: messageRecord._id.toString(),
      status: status.status,
      previousStatus,
      timestamp: status.timestamp ? new Date(Number(status.timestamp) * 1000).toISOString() : new Date().toISOString(),
      ...(contact && {
        contact: {
          id: contact._id.toString(),
          phone: contact.phone,
          name: contact.name,
        },
      }),
    }).catch((err) => this.logger.error(`[MessageStatus] Dispatcher error: ${err.message}`));
  }
}
