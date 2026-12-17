import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';

jest.mock('@notifyiq/config', () => ({
  env: { JWT_SECRET: 'test-secret', ADMIN_JWT_SECRET: 'admin-test-secret' },
}));

jest.mock('otplib', () => ({
  generate: jest.fn(),
  generateSecret: jest.fn().mockReturnValue('JBSWY3DPEHPK3PXP'),
  generateURI: jest.fn().mockReturnValue('otpauth://totp/NotifyIQ?secret=JBSWY3DPEHPK3PXP'),
  verify: jest.fn().mockResolvedValue({ valid: true }),
}));

jest.mock('qrcode', () => ({
  __esModule: true,
  default: { toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,qr') },
}));

import { AdminAuthService } from './admin-auth.service.js';
import { SuperAdmin } from '../../database/schemas/super-admin.schema.js';
import { AdminSession } from '../../database/schemas/admin-session.schema.js';

describe('AdminAuthService 2FA Security', () => {
  let service: AdminAuthService;
  let mockSuperAdminModel: any;
  let mockSessionModel: any;

  beforeEach(async () => {
    mockSuperAdminModel = {
      findOne: jest.fn(),
      findById: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    mockSessionModel = {
      create: jest.fn().mockResolvedValue({ _id: 'sess_1' }),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminAuthService,
        { provide: getModelToken(SuperAdmin.name), useValue: mockSuperAdminModel },
        { provide: getModelToken(AdminSession.name), useValue: mockSessionModel },
      ],
    }).compile();

    service = module.get<AdminAuthService>(AdminAuthService);
  });

  it('should preserve totpSecret on normal 2FA login without wiping it to null', async () => {
    const adminDoc: any = {
      _id: 'admin_1',
      email: 'admin@notifyiq.app',
      role: 'superadmin',
      isActive: true,
      isTotpEnabled: true,
      totpSecret: 'LIVE_SECRET_BASE32',
      pendingTotpSecret: null,
      backupCodes: [],
      save: jest.fn().mockResolvedValue(true),
    };
    mockSuperAdminModel.findById.mockResolvedValue(adminDoc);

    const challengeToken = jwt.sign(
      { superAdminId: 'admin_1', step: '2fa_required', aud: 'admin-portal' },
      'admin-test-secret',
    );

    const res = await service.verify2FA({ challengeToken, code: '123456' });
    expect(res.accessToken).toBeDefined();
    expect(adminDoc.totpSecret).toBe('LIVE_SECRET_BASE32');
    expect(adminDoc.isTotpEnabled).toBe(true);
  });

  it('should promote pendingTotpSecret and pendingBackupCodes during initial 2FA setup verification', async () => {
    const hashedCode = await bcrypt.hash('ABCD1234', 4);
    const adminDoc: any = {
      _id: 'admin_2',
      email: 'admin2@notifyiq.app',
      role: 'superadmin',
      isActive: true,
      isTotpEnabled: false,
      totpSecret: null,
      pendingTotpSecret: 'NEW_SETUP_SECRET',
      pendingBackupCodes: [hashedCode],
      pendingTotpSetupExpiresAt: new Date(Date.now() + 60_000),
      backupCodes: [],
      save: jest.fn().mockResolvedValue(true),
    };
    mockSuperAdminModel.findById.mockResolvedValue(adminDoc);

    const challengeToken = jwt.sign(
      { superAdminId: 'admin_2', step: '2fa_setup_required', aud: 'admin-portal' },
      'admin-test-secret',
    );

    const res = await service.verify2FA({ challengeToken, code: '123456' });
    expect(res.accessToken).toBeDefined();
    expect(adminDoc.totpSecret).toBe('NEW_SETUP_SECRET');
    expect(adminDoc.backupCodes).toEqual([hashedCode]);
    expect(adminDoc.pendingTotpSecret).toBeNull();
    expect(adminDoc.pendingBackupCodes).toBeNull();
  });

  it('should never return bcrypt hashes in setup2FA race fallback', async () => {
    mockSuperAdminModel.findById
      .mockResolvedValueOnce({
        _id: 'admin_3',
        email: 'admin3@notifyiq.app',
        isTotpEnabled: false,
        pendingTotpSecret: null,
      })
      .mockResolvedValueOnce({
        _id: 'admin_3',
        email: 'admin3@notifyiq.app',
        isTotpEnabled: false,
        pendingTotpSecret: 'RACE_SECRET',
        pendingBackupCodes: ['$2b$10$hash1', '$2b$10$hash2'],
      });
    mockSuperAdminModel.findOneAndUpdate.mockResolvedValue(null);

    const challengeToken = jwt.sign(
      { superAdminId: 'admin_3', step: '2fa_setup_required', aud: 'admin-portal' },
      'admin-test-secret',
    );

    const res = await service.setup2FA(challengeToken);
    expect(res.secret).toBe('RACE_SECRET');
    expect(res.backupCodes).toEqual([]);
  });
});
