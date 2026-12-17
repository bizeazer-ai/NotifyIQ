import { Injectable, CanActivate, ExecutionContext, UnauthorizedException, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '@notifyiq/config';
import { ApiKey, ApiKeyDocument } from '../../database/schemas/api-key.schema.js';
import { SubscriptionLockService, PlatformFeature } from '../services/subscription-lock.service.js';
import {
  API_KEY_SCOPES_KEY,
  assertApiKeyScopes,
  extractApiKeyPrefix,
  extractRawApiKeyFromHeaders,
} from './api-key.guard.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    workspaceId: string;
    role: string;
    email: string;
  };
  workspaceId?: string;
  apiKey?: {
    id: string;
    name: string;
    scopes: string[];
  };
  [key: string]: any;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Optional()
    @InjectModel(ApiKey.name)
    private readonly apiKeyModel?: Model<ApiKeyDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    // 1. Detect API Key from 'x-api-key' header or 'Authorization: Bearer nq_...' / 'Authorization: ApiKey ...'
    const rawApiKey = extractRawApiKeyFromHeaders(request.headers as any);
    if (rawApiKey) {
      return this.validateApiKey(context, request, rawApiKey);
    }

    // 2. Validate standard JWT Bearer token
    const authHeaderRaw = (request.headers as any)['authorization'] ?? (request.headers as any)['Authorization'];
    const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;

    if (!authHeader) {
      throw new UnauthorizedException(
        'Authentication credentials missing. Provide either an x-api-key header or Bearer token.',
      );
    }

    const [type, token] = authHeader.trim().split(/\s+/);

    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException('Invalid authorization header format');
    }

    try {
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
      request.user = {
        userId: decoded.userId,
        workspaceId: decoded.workspaceId,
        role: decoded.role,
        email: decoded.email,
      };

      // Seed workspaceId on the request for tenant context downstream
      request.workspaceId = decoded.workspaceId;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired authentication token');
    }
  }

  private async validateApiKey(
    context: ExecutionContext,
    request: AuthenticatedRequest,
    apiKey: string,
  ): Promise<boolean> {
    const prefix = extractApiKeyPrefix(apiKey);

    let keyRecord: any = null;
    if (this.apiKeyModel) {
      keyRecord = await this.apiKeyModel.findOne({ keyPrefix: prefix });
    } else if (mongoose.models && mongoose.models[ApiKey.name]) {
      keyRecord = await mongoose.models[ApiKey.name].findOne({ keyPrefix: prefix });
    } else if (mongoose.connection && mongoose.connection.readyState === 1) {
      const col = mongoose.connection.collection('apikeys');
      keyRecord = await col.findOne({ keyPrefix: prefix });
    }

    if (!keyRecord) {
      throw new UnauthorizedException('Invalid API Key');
    }

    if (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt)) {
      throw new UnauthorizedException('API Key has expired');
    }

    const isMatch = await bcrypt.compare(apiKey, keyRecord.keyHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid API Key credentials');
    }

    const workspaceId = keyRecord.workspaceId.toString();

    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(
        workspaceId,
        PlatformFeature.API_KEYS,
      );
    }

    const grantedScopes = keyRecord.scopes?.length ? keyRecord.scopes : ['send'];

    if (this.reflector) {
      const requiredScopes = this.reflector.getAllAndOverride<string[]>(API_KEY_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      assertApiKeyScopes(grantedScopes, requiredScopes);
    }

    // Track usage asynchronously without blocking response
    try {
      if (this.apiKeyModel) {
        this.apiKeyModel
          .updateOne({ _id: keyRecord._id }, { $set: { lastUsedAt: new Date() } })
          .catch(() => {});
      } else if (mongoose.connection && mongoose.connection.readyState === 1) {
        mongoose.connection
          .collection('apikeys')
          .updateOne({ _id: keyRecord._id }, { $set: { lastUsedAt: new Date() } })
          .catch(() => {});
      }
    } catch {}

    request.workspaceId = workspaceId;
    request.apiKey = {
      id: keyRecord._id.toString(),
      name: keyRecord.name,
      scopes: grantedScopes,
    };
    request.user = {
      userId: `api_key_${keyRecord._id}`,
      workspaceId,
      role: 'admin',
      email: `${keyRecord.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}@api.notifyiq`,
    };

    return true;
  }
}
