import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SocketModule } from '../socket/socket.module.js';
import { AiModule } from '../ai/ai.module.js';
import { FlowsController } from './flows.controller.js';
import { FlowsService } from './flows.service.js';
import { FlowExecutionEngine } from './flow-execution.engine.js';
import { CampaignFlowService } from './campaign-flow.service.js';

import { MessagesModule } from '../messages/messages.module.js';
import { OutboundWebhooksModule } from '../outbound-webhooks/outbound-webhooks.module.js';
import { WhatsappFlowsModule } from '../whatsapp-flows/whatsapp-flows.module.js';

@Module({
  imports: [DatabaseModule, SocketModule, AiModule, MessagesModule, OutboundWebhooksModule, WhatsappFlowsModule],
  controllers: [FlowsController],
  providers: [FlowsService, FlowExecutionEngine, CampaignFlowService],
  exports: [FlowsService, FlowExecutionEngine, CampaignFlowService],
})
export class FlowsModule {}

