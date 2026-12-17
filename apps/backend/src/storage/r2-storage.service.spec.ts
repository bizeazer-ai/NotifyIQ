jest.mock('@notifyiq/config', () => ({
  env: {
    R2_ACCOUNT_ID: undefined,
    R2_ACCESS_KEY_ID: undefined,
    R2_SECRET_ACCESS_KEY: undefined,
    R2_BUCKET: undefined,
    R2_ENDPOINT: undefined,
    R2_PUBLIC_URL: undefined,
    UTHO_ACCESS_KEY: undefined,
    UTHO_SECRET_KEY: undefined,
  },
}));

const mockS3Send = jest.fn();
const mockGetSignedUrl = jest.fn();

jest.mock('@aws-sdk/client-s3', () => {
  return {
    S3Client: jest.fn().mockImplementation(() => ({
      send: mockS3Send,
    })),
    PutObjectCommand: jest.fn().mockImplementation((input) => ({ type: 'PutObject', input })),
    GetObjectCommand: jest.fn().mockImplementation((input) => ({ type: 'GetObject', input })),
    DeleteObjectCommand: jest.fn().mockImplementation((input) => ({ type: 'DeleteObject', input })),
    HeadObjectCommand: jest.fn().mockImplementation((input) => ({ type: 'HeadObject', input })),
  };
});

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: any[]) => mockGetSignedUrl(...args),
}));

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { R2StorageService } from './r2-storage.service.js';

describe('R2StorageService', () => {
  let service: R2StorageService;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.MOCK_SERVICES;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET;
    delete process.env.R2_ENDPOINT;
    delete process.env.R2_PUBLIC_URL;
    delete process.env.UTHO_ACCESS_KEY;
    delete process.env.UTHO_SECRET_KEY;
    service = new R2StorageService();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('key generation and safety', () => {
    it('builds workspace-scoped sanitized keys and blocks path traversal', () => {
      const key = service.buildObjectKey('ws_123', 'knowledge', '../../secret file (1).pdf', 'doc_abc');
      expect(key).toBe('workspaces/ws_123/knowledge/doc_abc_secret_file__1_.pdf');

      expect(() => service.validateKey('../escape')).toThrow(BadRequestException);
      expect(() => service.validateKey('')).toThrow(BadRequestException);
    });
  });

  describe('graceful mock fallback mode', () => {
    it('stores, streams, checks existence, and deletes objects in memory when R2 is unconfigured', async () => {
      expect(service.isMockMode()).toBe(true);

      const key = service.buildObjectKey('ws_1', 'media', 'hello.txt', 'id1');
      const payload = Buffer.from('hello r2 mock');

      const uploaded = await service.uploadObject({
        key,
        body: payload,
        contentType: 'text/plain',
      });
      expect(uploaded.provider).toBe('mock');
      expect(uploaded.sizeBytes).toBe(payload.length);
      expect(await service.objectExists(key)).toBe(true);

      const bufRes = await service.getObjectBuffer(key);
      expect(bufRes.provider).toBe('mock');
      expect(bufRes.buffer.toString('utf8')).toBe('hello r2 mock');

      const streamRes = await service.getObjectStream(key);
      expect(streamRes.contentType).toBe('text/plain');
      const chunks: Buffer[] = [];
      for await (const c of streamRes.stream) chunks.push(Buffer.from(c));
      expect(Buffer.concat(chunks).toString('utf8')).toBe('hello r2 mock');

      const signed = await service.getSignedDownloadUrl(key);
      expect(signed.provider).toBe('mock');
      expect(signed.url).toBe('');

      const del = await service.deleteObject(key);
      expect(del.deleted).toBe(true);
      expect(await service.objectExists(key)).toBe(false);
      await expect(service.getObjectBuffer(key)).rejects.toThrow(NotFoundException);
    });
  });

  describe('Cloudflare R2 S3 mode', () => {
    beforeEach(() => {
      process.env.R2_ACCOUNT_ID = 'acct_123';
      process.env.R2_ACCESS_KEY_ID = 'r2_key';
      process.env.R2_SECRET_ACCESS_KEY = 'r2_secret';
      process.env.R2_BUCKET = 'notifyiq-r2-bucket';
      process.env.R2_PUBLIC_URL = 'https://cdn.example.com/';
      service = new R2StorageService();
    });

    it('uploads, generates presigned download URL, reads buffer/stream, and deletes via S3Client', async () => {
      expect(service.isMockMode()).toBe(false);
      expect(service.isConfigured()).toBe(true);

      mockS3Send.mockResolvedValueOnce({ ETag: '"etag123"' });
      const uploadRes = await service.uploadObject({
        key: 'workspaces/ws_1/knowledge/doc_1_guide.pdf',
        body: Buffer.from('pdf-bytes'),
        contentType: 'application/pdf',
      });

      expect(uploadRes).toEqual({
        key: 'workspaces/ws_1/knowledge/doc_1_guide.pdf',
        bucket: 'notifyiq-r2-bucket',
        provider: 'r2',
        etag: 'etag123',
        sizeBytes: 9,
        publicUrl: 'https://cdn.example.com/workspaces/ws_1/knowledge/doc_1_guide.pdf',
      });
      expect(mockS3Send).toHaveBeenCalledTimes(1);

      mockGetSignedUrl.mockResolvedValueOnce('https://acct_123.r2.cloudflarestorage.com/signed');
      const signed = await service.getSignedDownloadUrl('workspaces/ws_1/knowledge/doc_1_guide.pdf', {
        downloadFilename: 'User Guide.pdf',
        expiresInSeconds: 600,
      });
      expect(signed).toEqual({
        url: 'https://acct_123.r2.cloudflarestorage.com/signed',
        expiresInSeconds: 600,
        provider: 'r2',
      });

      mockS3Send.mockResolvedValueOnce({
        Body: Readable.from(Buffer.from('pdf-bytes')),
        ContentType: 'application/pdf',
        ContentLength: 9,
      });
      const buf = await service.getObjectBuffer('workspaces/ws_1/knowledge/doc_1_guide.pdf');
      expect(buf.provider).toBe('r2');
      expect(buf.buffer.toString('utf8')).toBe('pdf-bytes');

      mockS3Send.mockResolvedValueOnce({});
      const del = await service.deleteObject('workspaces/ws_1/knowledge/doc_1_guide.pdf');
      expect(del).toEqual({ deleted: true, provider: 'r2' });
    });

    it('maps NoSuchKey from S3 to NotFoundException', async () => {
      const noSuchKeyErr: any = new Error('NoSuchKey');
      noSuchKeyErr.name = 'NoSuchKey';
      mockS3Send.mockRejectedValueOnce(noSuchKeyErr);

      await expect(service.getObjectStream('workspaces/ws_1/media/missing.png')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
