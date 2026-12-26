import { Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { env } from '@notifyiq/config';
import { RedisService } from '../common/services/redis.service.js';

const SOCKET_BROADCAST_CHANNEL = 'notifyiq:socket:broadcast';

@WebSocketGateway({
  cors: {
    origin: '*', // Customize this in production to match your client URL
  },
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(SocketGateway.name);
  private readonly instanceId = crypto.randomBytes(6).toString('hex');
  private pubClient: any = null;
  private subClient: any = null;

  constructor(@Optional() private readonly redisService?: RedisService) {}

  async onModuleInit() {
    if (!this.redisService?.isAvailable()) {
      return;
    }
    try {
      const baseClient = this.redisService.getClient();
      this.pubClient = baseClient.duplicate();
      this.subClient = baseClient.duplicate();

      await Promise.all([
        this.subClient.subscribe(SOCKET_BROADCAST_CHANNEL),
      ]);

      this.subClient.on('message', (channel: string, rawMsg: string) => {
        if (channel !== SOCKET_BROADCAST_CHANNEL || !this.server) return;
        try {
          const parsed = JSON.parse(rawMsg);
          if (parsed?.origin === this.instanceId) return; // Already emitted locally
          if (parsed?.room && parsed?.event) {
            this.server.to(parsed.room).emit(parsed.event, parsed.payload);
          }
        } catch {
          // ignore malformed pub/sub message
        }
      });

      this.logger.log('Cross-pod Redis Socket.IO broadcast fan-out enabled');
    } catch (err: any) {
      this.logger.warn(`Socket Redis pub/sub unavailable, using single-pod emit: ${err?.message || err}`);
    }
  }

  async onModuleDestroy() {
    await Promise.all([
      this.pubClient?.quit?.().catch(() => {}),
      this.subClient?.quit?.().catch(() => {}),
    ]);
  }

  handleConnection(client: Socket) {
    try {
      const authHeader = client.handshake.auth?.token || client.handshake.query?.token;
      if (!authHeader) {
        client.disconnect();
        return;
      }

      const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;

      let decoded: any;
      if (
        process.env.MOCK_SERVICES === 'true' &&
        process.env.NODE_ENV !== 'production' &&
        token === 'mock-jwt-token-admin-notifyiq'
      ) {
        decoded = {
          userId: 'usr_mock_admin',
          workspaceId: 'ws_mock_default',
          role: 'admin',
          email: 'admin@bizeazer.in',
        };
      } else {
        decoded = jwt.verify(token, env.JWT_SECRET) as any;
      }
      const workspaceId = decoded.workspaceId;

      if (!workspaceId) {
        client.disconnect();
        return;
      }

      const roomName = `workspace:${workspaceId}`;
      client.join(roomName);

      (client as any).workspaceId = workspaceId;
      (client as any).user = decoded;
    } catch (err: any) {
      this.logger.warn(`Socket connection rejected (${client.id}): ${err?.message || err}`);
      client.disconnect();
    }
  }

  handleDisconnect(_client: Socket) {
    // Socket.IO automatically removes disconnected sockets from joined rooms
  }

  /**
   * Emits an event strictly to sockets within a specific workspace room
   * and fans out to peer pods via Redis pub/sub when available.
   */
  emitToWorkspace(workspaceId: string, event: string, payload: any) {
    const roomName = `workspace:${workspaceId}`;
    this.server?.to(roomName).emit(event, payload);

    if (this.pubClient && this.redisService?.isAvailable()) {
      try {
        const serialized = JSON.stringify({
          origin: this.instanceId,
          room: roomName,
          event,
          payload,
        });
        void this.pubClient.publish(SOCKET_BROADCAST_CHANNEL, serialized).catch(() => {});
      } catch {
        // ignore serialization errors on non-plain objects
      }
    }
  }
}
