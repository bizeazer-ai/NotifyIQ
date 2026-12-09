import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  Optional,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import bcrypt from 'bcrypt';
import { ApiKey, ApiKeyDocument } from '../../database/schemas/api-key.schema.js';
import type { AuthenticatedRequest } from './auth.guard.js';
import { SubscriptionLockService, PlatformFeature } from '../services/subscription-lock.service.js';

export const API_KEY_SCOPES_KEY = 'api_key_scopes';

/**
 * Marks a controller or route handler with acceptable API Key scopes.
 * If authenticated via API Key, the key must possess 'all' or at least one of these scopes.
 * Dashboard JWT sessions bypass API key scope checks (governed by WorkspaceRolesGuard).
 */
export const RequireScopes = (...scopes: string[]) => SetMetadata(API_KEY_SCOPES_KEY, scopes);

/**
 * Extracts raw API key string from 'x-api-key' header or 'Authorization: Bearer nq_...' / 'ApiKey ...'.
 */
export function extractRawApiKeyFromHeaders(headers: Record<string, any> = {}): string | undefined {
  const xApiKeyRaw = headers['x-api-key'] ?? headers['X-Api-Key'];
  const xApiKey = Array.isArray(xApiKeyRaw) ? xApiKeyRaw[0] : xApiKeyRaw;
  if (typeof xApiKey === 'string' && xApiKey.trim()) {
    return xApiKey.trim();
  }

  const authHeaderRaw = headers['authorization'] ?? headers['Authorization'];
  const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    const [type, token] = authHeader.trim().split(/\s+/);
    if (
      (type === 'Bearer' && (token?.startsWith('nq_') || token?.startsWith('nfq_'))) ||
      type === 'ApiKey' ||
      type === 'apikey'
    ) {
      return token?.trim();
    }
  }

  return undefined;
}

/**
 * Extracts the indexed 16-char (or prefix-segmented) key prefix matching ApiKeysService.createApiKey.
 * Format: nq_live_<8 hex chars>
 */
export function extractApiKeyPrefix(apiKey: string): string {
  const trimmed = (apiKey || '').trim();
  if (trimmed.includes('_')) {
    const parts = trimmed.split('_');
    if (parts.length >= 3 && parts[2].length >= 8) {
      return `${parts[0]}_${parts[1]}_${parts[2].slice(0, 8)}`;
    }
  }
  return trimmed.slice(0, 16);
}

/**
 * Verifies that an API key's granted scopes satisfy at least one required scope (or 'all').
 */
export function assertApiKeyScopes(grantedScopes: string[] = [], requiredScopes?: string[]): void {
  if (!requiredScopes || requiredScopes.length === 0) {
    return;
  }
  const normalized = grantedScopes.map((s) => String(s).toLowerCase());
  if (normalized.includes('all')) {
    return;
  }
  const hasScope = requiredScopes.some((req) => normalized.includes(req.toLowerCase()));
  if (!hasScope) {
    throw new ForbiddenException(
      `API Key lacks required scope. Required one of: ${requiredScopes.join(', ')}`,
    );
  }
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @InjectModel(ApiKey.name)
    private readonly apiKeyModel: Model<ApiKeyDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
    @Optional() private readonly reflector?: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const apiKey = extractRawApiKeyFromHeaders(request.headers as any);

    if (!apiKey) {
      throw new UnauthorizedException('API Key is missing');
    }

    const prefix = extractApiKeyPrefix(apiKey);

    const keyRecord = await this.apiKeyModel.findOne({ keyPrefix: prefix });
    if (!keyRecord) {
      throw new UnauthorizedException('Invalid API Key prefix');
    }

    // Check expiration
    if (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt)) {
      throw new UnauthorizedException('API Key has expired');
    }

    // Verify hash
    const isMatch = await bcrypt.compare(apiKey, keyRecord.keyHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid API Key credentials');
    }

    const workspaceId = keyRecord.workspaceId.toString();

    // Subscription plan check
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(
        workspaceId,
        PlatformFeature.API_KEYS,
      );
    }

    const grantedScopes = keyRecord.scopes?.length ? keyRecord.scopes : ['send'];

    // Scope enforcement when @RequireScopes(...) is declared
    if (this.reflector) {
      const requiredScopes = this.reflector.getAllAndOverride<string[]>(API_KEY_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      assertApiKeyScopes(grantedScopes, requiredScopes);
    }

    // Track usage asynchronously without blocking response
    this.apiKeyModel
      .updateOne({ _id: keyRecord._id }, { $set: { lastUsedAt: new Date() } })
      .catch((err) => console.error('Failed to update API Key lastUsedAt:', err));

    // Populate context on request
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
