import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { MessagesModule } from '../messages/messages.module.js';
import { SocketModule } from '../socket/socket.module.js';
import { OutboundWebhooksModule } from '../outbound-webhooks/outbound-webhooks.module.js';
import { WhatsappFlowsController } from './whatsapp-flows.controller.js';
import { WhatsappFlowsService } from './whatsapp-flows.service.js';

@Module({
  imports: [DatabaseModule, MessagesModule, SocketModule, OutboundWebhooksModule],
  controllers: [WhatsappFlowsController],
  providers: [WhatsappFlowsService],
  exports: [WhatsappFlowsService],
})
export class WhatsappFlowsModule {}

