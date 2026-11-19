import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';
import { PlatformFeaturesService } from './platform-features.service.js';
import { PlatformFeatureDefinition } from '../../database/schemas/platform-feature.schema.js';
import { DEFAULT_PLATFORM_FEATURES } from '../../common/constants/platform-features.constant.js';

describe('PlatformFeaturesService', () => {
  let service: PlatformFeaturesService;
  let featureModel: any;

  beforeEach(async () => {
    featureModel = {
      findOneAndUpdate: jest.fn().mockResolvedValue({}),
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      create: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlatformFeaturesService,
        {
          provide: getModelToken(PlatformFeatureDefinition.name),
          useValue: featureModel,
        },
      ],
    }).compile();

    service = module.get<PlatformFeaturesService>(PlatformFeaturesService);
  });

  it('should seed all default platform features idempotently on boot', async () => {
    await service.onModuleInit();
    expect(featureModel.findOneAndUpdate).toHaveBeenCalledTimes(DEFAULT_PLATFORM_FEATURES.length);
  });

  it('should create a new dynamic feature with lowercase snake_case slug', async () => {
    featureModel.findOne.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });
    const mockCreated = {
      key: 'whatsapp_flows',
      name: 'WhatsApp Interactive Flows',
      description: 'Native forms inside WhatsApp',
      category: 'automation',
      isActive: true,
    };
    featureModel.create.mockResolvedValueOnce(mockCreated);

    const result = await service.createFeature({
      key: 'whatsapp_flows',
      name: 'WhatsApp Interactive Flows',
      description: 'Native forms inside WhatsApp',
      category: 'automation',
    });

    expect(result).toEqual(mockCreated);
    expect(featureModel.create).toHaveBeenCalledWith(mockCreated);
  });

  it('should reject invalid feature keys', async () => {
    await expect(
      service.createFeature({
        key: 'Invalid Key!',
        name: 'Bad Feature',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should reject duplicate feature keys with ConflictException', async () => {
    featureModel.findOne.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue({ key: 'broadcasting' }),
    });

    await expect(
      service.createFeature({
        key: 'broadcasting',
        name: 'Duplicate',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('should update an existing feature and throw NotFoundException for unknown key', async () => {
    const save = jest.fn().mockResolvedValue(true);
    const existingDoc = {
      key: 'whatsapp_flows',
      name: 'Old Name',
      description: '',
      category: 'general',
      isActive: true,
      save,
    };
    featureModel.findOne.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(existingDoc) });

    const updated = await service.updateFeature('whatsapp_flows', {
      name: 'New Flows Name',
      isActive: false,
    });

    expect(updated.name).toBe('New Flows Name');
    expect(updated.isActive).toBe(false);
    expect(save).toHaveBeenCalled();

    featureModel.findOne.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });
    await expect(service.updateFeature('missing_key', { isActive: false })).rejects.toThrow(
      NotFoundException,
    );
  });
});
