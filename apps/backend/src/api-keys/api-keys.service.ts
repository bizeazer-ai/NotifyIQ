import { Injectable, NotFoundException, BadRequestException, UnauthorizedException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { ApiKey, ApiKeyDocument, API_KEY_SCOPES } from '../database/schemas/api-key.schema.js';
import { CreateApiKeyDto } from './dto/create-api-key.dto.js';
import { SubscriptionLockService, PlatformFeature } from '../common/services/subscription-lock.service.js';
import { extractApiKeyPrefix } from '../common/guards/api-key.guard.js';

@Injectable()
export class ApiKeysService {
  constructor(
    @InjectModel(ApiKey.name)
    private readonly apiKeyModel: Model<ApiKeyDocument>,
    @Optional() private readonly subscriptionLockService?: SubscriptionLockService,
  ) {}

  /**
   * Generates a new cryptographically secure API Key for the workspace.
   * Format: nq_live_<random_hex_48>
   */
  async createApiKey(workspaceId: string, dto: CreateApiKeyDto) {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.API_KEYS);
    }

    if (!dto.name || !dto.name.trim()) {
      throw new BadRequestException('A descriptive name for the API key is required');
    }

    const randomSecret = crypto.randomBytes(24).toString('hex');
    const secretKey = `nq_live_${randomSecret}`;
    const prefix = `nq_live_${randomSecret.slice(0, 8)}`;
    const keyHash = await bcrypt.hash(secretKey, 10);

    let expiresAt: Date | null = null;
    if (dto.expiresInDays && dto.expiresInDays > 0) {
      const now = new Date();
      now.setDate(now.getDate() + dto.expiresInDays);
      expiresAt = now;
    }

    const validScopes: readonly string[] = API_KEY_SCOPES;
    let scopes: string[];
    if (dto.scopes && dto.scopes.length > 0) {
      const invalidScopes = dto.scopes.filter((s) => !validScopes.includes(s));
      if (invalidScopes.length > 0) {
        throw new BadRequestException(
          `Invalid API key scope(s): ${invalidScopes.join(', ')}. Allowed scopes: ${validScopes.join(', ')}`,
        );
      }
      scopes = Array.from(new Set(dto.scopes));
    } else {
      scopes = ['send', 'read', 'webhook', 'flows'];
    }

    const apiKeyRecord = await this.apiKeyModel.create({
      workspaceId,
      name: dto.name.trim(),
      keyPrefix: prefix,
      keyHash,
      scopes,
      expiresAt,
      lastUsedAt: null,
    });

    console.log(`[ApiKeysService] Created API key '${apiKeyRecord.name}' (Prefix: ${prefix}) for workspace: ${workspaceId}`);

    return {
      id: apiKeyRecord._id.toString(),
      name: apiKeyRecord.name,
      keyPrefix: apiKeyRecord.keyPrefix,
      apiKey: secretKey, // Returned ONLY on initial creation
      scopes: apiKeyRecord.scopes,
      expiresAt: apiKeyRecord.expiresAt,
      createdAt: (apiKeyRecord as any).createdAt || new Date(),
    };
  }

  /**
   * Lists all active API Keys for a workspace without exposing secret hashes.
   */
  async listApiKeys(workspaceId: string) {
    const keys = await this.apiKeyModel
      .find({ workspaceId })
      .sort({ createdAt: -1 })
      .select('-keyHash')
      .lean();

    return keys.map((k: any) => ({
      id: k._id.toString(),
      name: k.name,
      keyPrefix: k.keyPrefix,
      scopes: k.scopes || ['send', 'read'],
      lastUsedAt: k.lastUsedAt || null,
      expiresAt: k.expiresAt || null,
      createdAt: k.createdAt,
      isExpired: k.expiresAt ? new Date() > new Date(k.expiresAt) : false,
    }));
  }

  /**
   * Permanently revokes an API Key.
   */
  async revokeApiKey(workspaceId: string, keyId: string) {
    const key = await this.apiKeyModel.findOne({ _id: keyId, workspaceId });
    if (!key) {
      throw new NotFoundException('API Key not found or does not belong to this workspace');
    }

    await this.apiKeyModel.deleteOne({ _id: keyId, workspaceId });
    console.log(`[ApiKeysService] Revoked API key '${key.name}' (${key.keyPrefix}) for workspace: ${workspaceId}`);

    return {
      success: true,
      message: `API Key '${key.name}' was revoked successfully`,
      id: keyId,
    };
  }

  /**
   * Rotates an existing API Key: regenerates secret token while keeping the same ID and name.
   */
  async rotateApiKey(workspaceId: string, keyId: string) {
    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(workspaceId, PlatformFeature.API_KEYS);
    }

    const key = await this.apiKeyModel.findOne({ _id: keyId, workspaceId });
    if (!key) {
      throw new NotFoundException('API Key not found or does not belong to this workspace');
    }

    const randomSecret = crypto.randomBytes(24).toString('hex');
    const newSecretKey = `nq_live_${randomSecret}`;
    const newPrefix = `nq_live_${randomSecret.slice(0, 8)}`;
    const newKeyHash = await bcrypt.hash(newSecretKey, 10);

    key.keyPrefix = newPrefix;
    key.keyHash = newKeyHash;
    key.lastUsedAt = null;
    await key.save();

    console.log(`[ApiKeysService] Rotated API key '${key.name}' (New Prefix: ${newPrefix}) for workspace: ${workspaceId}`);

    return {
      id: key._id.toString(),
      name: key.name,
      keyPrefix: newPrefix,
      apiKey: newSecretKey, // Returned ONLY on rotation
      scopes: key.scopes,
      expiresAt: key.expiresAt,
    };
  }

  /**
   * Validates an API Key string, verifies hash, expiration, and checks subscription plan gating.
   */
  async validateApiKey(apiKey: string): Promise<ApiKeyDocument> {
    if (!apiKey) {
      throw new UnauthorizedException('API Key is missing');
    }

    const prefix = extractApiKeyPrefix(apiKey);

    const keyRecord = await this.apiKeyModel.findOne({ keyPrefix: prefix });
    if (!keyRecord) {
      throw new UnauthorizedException('Invalid API Key prefix');
    }

    if (keyRecord.expiresAt && new Date() > keyRecord.expiresAt) {
      throw new UnauthorizedException('API Key has expired');
    }

    const isMatch = await bcrypt.compare(apiKey, keyRecord.keyHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid API Key credentials');
    }

    if (this.subscriptionLockService) {
      await this.subscriptionLockService.assertFeatureAccess(
        keyRecord.workspaceId.toString(),
        PlatformFeature.API_KEYS,
      );
    }

    this.apiKeyModel.updateOne(
      { _id: keyRecord._id },
      { $set: { lastUsedAt: new Date() } }
    ).catch(err => console.error('Failed to update API Key lastUsedAt:', err));

    return keyRecord;
  }
}
