import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'node:stream';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '@notifyiq/config';

export interface UploadObjectParams {
  key: string;
  body: Buffer | Uint8Array | Readable;
  contentType: string;
  contentLength?: number;
  metadata?: Record<string, string>;
}

export interface UploadObjectResult {
  key: string;
  bucket: string;
  provider: 'r2' | 'mock';
  etag?: string;
  sizeBytes: number;
  publicUrl?: string;
}

export interface SignedDownloadUrlOptions {
  expiresInSeconds?: number;
  downloadFilename?: string;
  contentType?: string;
  inline?: boolean;
}

export interface SignedDownloadUrlResult {
  url: string;
  expiresInSeconds: number;
  provider: 'r2' | 'mock';
}

export interface ObjectStreamResult {
  stream: Readable;
  contentType: string;
  contentLength?: number;
  provider: 'r2' | 'mock';
}

export interface ObjectBufferResult {
  buffer: Buffer;
  contentType: string;
  contentLength?: number;
  provider: 'r2' | 'mock';
}

interface MockStoredObject {
  buffer: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
  sizeBytes: number;
  createdAt: Date;
}

@Injectable()
export class R2StorageService {
  private readonly logger = new Logger(R2StorageService.name);
  private readonly mockStore = new Map<string, MockStoredObject>();
  private cachedClient: S3Client | null = null;
  private cachedClientSignature = '';

  /**
   * Resolves active R2 (or optional Utho S3-compatible) configuration.
   * Returns null when MOCK_SERVICES=true or credentials are absent.
   */
  private resolveConfig(): {
    endpoint: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
    publicUrl?: string;
    backend: 'r2' | 'utho';
  } | null {
    if (process.env.MOCK_SERVICES === 'true') {
      return null;
    }

    const r2AccessKey = process.env.R2_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID;
    const r2SecretKey = process.env.R2_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY;
    const r2AccountId = process.env.R2_ACCOUNT_ID || env.R2_ACCOUNT_ID;
    const r2Endpoint =
      process.env.R2_ENDPOINT ||
      env.R2_ENDPOINT ||
      (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : undefined);
    const r2Bucket = process.env.R2_BUCKET || env.R2_BUCKET || 'notifyiq-storage';
    const r2PublicUrl = process.env.R2_PUBLIC_URL || env.R2_PUBLIC_URL;

    if (r2AccessKey && r2SecretKey && r2Endpoint) {
      return {
        endpoint: r2Endpoint.replace(/\/+$/, ''),
        region: 'auto',
        accessKeyId: r2AccessKey,
        secretAccessKey: r2SecretKey,
        bucket: r2Bucket,
        publicUrl: r2PublicUrl ? r2PublicUrl.replace(/\/+$/, '') : undefined,
        backend: 'r2',
      };
    }

    // Optional Utho S3 fallback if R2 is unconfigured
    const uthoAccessKey = process.env.UTHO_ACCESS_KEY || env.UTHO_ACCESS_KEY;
    const uthoSecretKey = process.env.UTHO_SECRET_KEY || env.UTHO_SECRET_KEY;
    if (uthoAccessKey && uthoSecretKey) {
      return {
        endpoint: (process.env.UTHO_ENDPOINT || env.UTHO_ENDPOINT || 'https://sos.utho.com').replace(/\/+$/, ''),
        region: 'ap-south-1',
        accessKeyId: uthoAccessKey,
        secretAccessKey: uthoSecretKey,
        bucket: process.env.UTHO_BUCKET || env.UTHO_BUCKET || 'notifyiq-exports',
        backend: 'utho',
      };
    }

    return null;
  }

  private getClient(): { client: S3Client; bucket: string; publicUrl?: string; backend: 'r2' | 'utho' } | null {
    const cfg = this.resolveConfig();
    if (!cfg) return null;

    const signature = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucket}`;
    if (!this.cachedClient || this.cachedClientSignature !== signature) {
      this.cachedClient = new S3Client({
        region: cfg.region,
        endpoint: cfg.endpoint,
        credentials: {
          accessKeyId: cfg.accessKeyId,
          secretAccessKey: cfg.secretAccessKey,
        },
        forcePathStyle: cfg.backend === 'utho',
      });
      this.cachedClientSignature = signature;
    }

    return {
      client: this.cachedClient,
      bucket: cfg.bucket,
      publicUrl: cfg.publicUrl,
      backend: cfg.backend,
    };
  }

  isMockMode(): boolean {
    return this.resolveConfig() === null;
  }

  isConfigured(): boolean {
    return this.resolveConfig() !== null;
  }

  /**
   * Builds a workspace-scoped, path-traversal-safe R2 object key.
   */
  buildObjectKey(
    workspaceId: string,
    category: 'knowledge' | 'media' | 'exports',
    filename: string,
    prefixId?: string,
  ): string {
    const safeWorkspace = String(workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
    const baseName = path.basename(filename || 'file.bin');
    const ext = path.extname(baseName).toLowerCase().replace(/[^a-z0-9.]/g, '') || '';
    const stem = path
      .basename(baseName, path.extname(baseName))
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60) || 'file';
    const uid = (prefixId || `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`).replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    return `workspaces/${safeWorkspace}/${category}/${uid}_${stem}${ext}`;
  }

  /**
   * Validates that a key cannot perform path traversal.
   */
  validateKey(key: string): string {
    const normalized = String(key || '').trim().replace(/^\/+/, '');
    if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
      throw new BadRequestException('Invalid storage object key.');
    }
    return normalized;
  }

  getPublicUrl(key: string): string | null {
    const safeKey = this.validateKey(key);
    const cfg = this.resolveConfig();
    if (!cfg?.publicUrl) return null;
    return `${cfg.publicUrl}/${safeKey}`;
  }

  private async toBuffer(body: Buffer | Uint8Array | Readable): Promise<Buffer> {
    if (Buffer.isBuffer(body)) return body;
    if (body instanceof Uint8Array) return Buffer.from(body);
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  private encodeContentDisposition(filename: string, inline = false): string {
    const safeName = path.basename(filename).replace(/["\r\n]/g, '_');
    const mode = inline ? 'inline' : 'attachment';
    return `${mode}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
  }

  async uploadObject(params: UploadObjectParams): Promise<UploadObjectResult> {
    const key = this.validateKey(params.key);
    const contentType = params.contentType || 'application/octet-stream';
    const buffer = await this.toBuffer(params.body);
    const sizeBytes = params.contentLength ?? buffer.length;

    const resolved = this.getClient();
    if (!resolved) {
      this.mockStore.set(key, {
        buffer,
        contentType,
        metadata: params.metadata,
        sizeBytes,
        createdAt: new Date(),
      });
      this.logger.debug(`[R2StorageService][Mock] Stored object key=${key} (${sizeBytes} bytes)`);
      return {
        key,
        bucket: 'mock-bucket',
        provider: 'mock',
        etag: crypto.createHash('md5').update(buffer).digest('hex'),
        sizeBytes,
      };
    }

    const command = new PutObjectCommand({
      Bucket: resolved.bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      ContentLength: sizeBytes,
      Metadata: params.metadata,
    });

    const response = await resolved.client.send(command);
    const publicUrl = resolved.publicUrl ? `${resolved.publicUrl}/${key}` : undefined;

    this.logger.log(
      `[R2StorageService][${resolved.backend.toUpperCase()}] Uploaded key=${key} (${sizeBytes} bytes) to bucket=${resolved.bucket}`,
    );

    return {
      key,
      bucket: resolved.bucket,
      provider: 'r2',
      etag: response?.ETag?.replace(/"/g, ''),
      sizeBytes,
      publicUrl,
    };
  }

  async getSignedDownloadUrl(
    key: string,
    options: SignedDownloadUrlOptions = {},
  ): Promise<SignedDownloadUrlResult> {
    const safeKey = this.validateKey(key);
    const expiresInSeconds = Math.min(Math.max(options.expiresInSeconds ?? 900, 60), 7 * 24 * 3600);

    const resolved = this.getClient();
    if (!resolved) {
      if (!this.mockStore.has(safeKey)) {
        throw new NotFoundException(`Storage object '${safeKey}' not found.`);
      }
      return {
        url: '',
        expiresInSeconds,
        provider: 'mock',
      };
    }

    const command = new GetObjectCommand({
      Bucket: resolved.bucket,
      Key: safeKey,
      ...(options.downloadFilename
        ? { ResponseContentDisposition: this.encodeContentDisposition(options.downloadFilename, options.inline) }
        : {}),
      ...(options.contentType ? { ResponseContentType: options.contentType } : {}),
    });

    const url = await getSignedUrl(resolved.client, command, { expiresIn: expiresInSeconds });
    return {
      url,
      expiresInSeconds,
      provider: 'r2',
    };
  }

  async getObjectStream(key: string): Promise<ObjectStreamResult> {
    const safeKey = this.validateKey(key);
    const resolved = this.getClient();

    if (!resolved) {
      const mockObj = this.mockStore.get(safeKey);
      if (!mockObj) {
        throw new NotFoundException(`Storage object '${safeKey}' not found.`);
      }
      return {
        stream: Readable.from(mockObj.buffer),
        contentType: mockObj.contentType,
        contentLength: mockObj.sizeBytes,
        provider: 'mock',
      };
    }

    try {
      const response = await resolved.client.send(
        new GetObjectCommand({
          Bucket: resolved.bucket,
          Key: safeKey,
        }),
      );

      if (!response.Body) {
        throw new NotFoundException(`Storage object '${safeKey}' has an empty body.`);
      }

      let stream: Readable;
      if (response.Body instanceof Readable) {
        stream = response.Body;
      } else if (typeof (response.Body as any).transformToByteArray === 'function') {
        const bytes = await (response.Body as any).transformToByteArray();
        stream = Readable.from(Buffer.from(bytes));
      } else if (typeof (response.Body as any).transformToWebStream === 'function') {
        stream = Readable.fromWeb((response.Body as any).transformToWebStream());
      } else {
        throw new NotFoundException(`Unable to read stream for object '${safeKey}'.`);
      }

      return {
        stream,
        contentType: response.ContentType || 'application/octet-stream',
        contentLength: response.ContentLength,
        provider: 'r2',
      };
    } catch (err: any) {
      if (err instanceof NotFoundException) throw err;
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException(`Storage object '${safeKey}' not found.`);
      }
      throw err;
    }
  }

  async getObjectBuffer(key: string): Promise<ObjectBufferResult> {
    const safeKey = this.validateKey(key);
    const resolved = this.getClient();

    if (!resolved) {
      const mockObj = this.mockStore.get(safeKey);
      if (!mockObj) {
        throw new NotFoundException(`Storage object '${safeKey}' not found.`);
      }
      return {
        buffer: Buffer.from(mockObj.buffer),
        contentType: mockObj.contentType,
        contentLength: mockObj.sizeBytes,
        provider: 'mock',
      };
    }

    try {
      const response = await resolved.client.send(
        new GetObjectCommand({
          Bucket: resolved.bucket,
          Key: safeKey,
        }),
      );

      if (!response.Body) {
        throw new NotFoundException(`Storage object '${safeKey}' has an empty body.`);
      }

      let buffer: Buffer;
      if (typeof (response.Body as any).transformToByteArray === 'function') {
        buffer = Buffer.from(await (response.Body as any).transformToByteArray());
      } else if (response.Body instanceof Readable) {
        buffer = await this.toBuffer(response.Body);
      } else {
        throw new NotFoundException(`Unable to read buffer for object '${safeKey}'.`);
      }

      return {
        buffer,
        contentType: response.ContentType || 'application/octet-stream',
        contentLength: response.ContentLength ?? buffer.length,
        provider: 'r2',
      };
    } catch (err: any) {
      if (err instanceof NotFoundException) throw err;
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException(`Storage object '${safeKey}' not found.`);
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<{ deleted: boolean; provider: 'r2' | 'mock' }> {
    const safeKey = this.validateKey(key);
    const resolved = this.getClient();

    if (!resolved) {
      const existed = this.mockStore.delete(safeKey);
      this.logger.debug(`[R2StorageService][Mock] Deleted key=${safeKey} (existed=${existed})`);
      return { deleted: existed, provider: 'mock' };
    }

    await resolved.client.send(
      new DeleteObjectCommand({
        Bucket: resolved.bucket,
        Key: safeKey,
      }),
    );

    this.logger.log(`[R2StorageService] Deleted key=${safeKey} from bucket=${resolved.bucket}`);
    return { deleted: true, provider: 'r2' };
  }

  async objectExists(key: string): Promise<boolean> {
    const safeKey = this.validateKey(key);
    const resolved = this.getClient();

    if (!resolved) {
      return this.mockStore.has(safeKey);
    }

    try {
      await resolved.client.send(
        new HeadObjectCommand({
          Bucket: resolved.bucket,
          Key: safeKey,
        }),
      );
      return true;
    } catch (err: any) {
      if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404) {
        return false;
      }
      throw err;
    }
  }

  /**
   * Clears in-memory mock store (intended for unit tests).
   */
  clearMockStore(): void {
    this.mockStore.clear();
  }
}
