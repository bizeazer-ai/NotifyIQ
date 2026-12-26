import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { WorkspaceDocument } from '../../../database/schemas/workspace.schema.js';
import {
  WhatsappFlow,
  WhatsappFlowDocument,
  WHATSAPP_FLOW_STATUSES,
  WhatsappFlowStatus,
} from '../../../database/schemas/whatsapp-flow.schema.js';
import { OutboundWebhookDispatcher } from '../../../outbound-webhooks/outbound-webhook.dispatcher.js';
import { SocketGateway } from '../../../socket/socket.gateway.js';
import { ExecutionTraceService } from '../../../execution-traces/execution-trace.service.js';

/**
 * FlowStatusListener
 *
 * Handles WhatsApp `flows` field lifecycle webhooks from Meta
 * (e.g. FLOW_STATUS_CHANGE: DRAFT -> PUBLISHED, THROTTLED, BLOCKED, DEPRECATED).
 */
@Injectable()
export class FlowStatusListener {
  private readonly logger = new Logger(FlowStatusListener.name);

  constructor(
    @InjectModel(WhatsappFlow.name) private readonly flowModel: Model<WhatsappFlowDocument>,
    private readonly dispatcher: OutboundWebhookDispatcher,
    @Optional() private readonly socketGateway?: SocketGateway,
    @Optional() private readonly traceService?: ExecutionTraceService,
  ) {}

  async handle(change: any, workspace: WorkspaceDocument): Promise<void> {
    if (change?.field !== 'flows') return;

    const val = change.value;
    if (!val) return;

    const workspaceId = workspace._id.toString();
    const metaFlowId = val.flow_id ? String(val.flow_id) : null;
    const rawNewStatus = (val.new_status || val.status || '').toUpperCase();
    const eventName = val.event || 'FLOW_STATUS_CHANGE';

    this.logger.log(
      `[FlowStatus] Meta Flow ${metaFlowId || 'unknown'} event=${eventName} status=${rawNewStatus} (workspace: ${workspaceId})`,
    );

    if (metaFlowId && WHATSAPP_FLOW_STATUSES.includes(rawNewStatus as WhatsappFlowStatus)) {
      await this.flowModel.findOneAndUpdate(
        { workspaceId, metaFlowId },
        {
          $set: {
            status: rawNewStatus as WhatsappFlowStatus,
          },
        },
      );
    }

    await this.traceService?.updateTraceMeta(undefined, {
      flowId: metaFlowId,
      title: `WhatsApp Flow ${metaFlowId || 'unknown'} → ${rawNewStatus || eventName}`,
    });
    await this.traceService?.recordStep({
      stage: 'whatsapp_flow_status',
      name: `Update WhatsApp Flow Lifecycle Status (${rawNewStatus || eventName})`,
      component: 'FlowStatusListener',
      status: rawNewStatus === 'BLOCKED' ? 'warning' : 'success',
      summary: `Meta Flow ${metaFlowId} → ${rawNewStatus}`,
      input: val,
      output: { metaFlowId, event: eventName, newStatus: rawNewStatus },
    });

    if (this.socketGateway) {
      this.socketGateway.emitToWorkspace(workspaceId, 'whatsapp_flow.status_changed', {
        metaFlowId,
        event: eventName,
        oldStatus: val.old_status || null,
        newStatus: rawNewStatus || null,
        message: val.message || null,
        errorType: val.error_type || null,
      });
    }

    this.dispatcher
      .dispatchEvent(workspaceId, 'whatsapp_flow.status_changed', {
        metaFlowId,
        event: eventName,
        oldStatus: val.old_status || null,
        newStatus: rawNewStatus || null,
        message: val.message || null,
        errorType: val.error_type || null,
      })
      .catch((err) => this.logger.error(`[FlowStatus] Dispatcher error: ${err.message}`));
  }
}

