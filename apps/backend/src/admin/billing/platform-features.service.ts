import {
  Injectable,
  OnModuleInit,
  Logger,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  PlatformFeatureDefinition,
  PlatformFeatureDefinitionDocument,
} from '../../database/schemas/platform-feature.schema.js';
import { DEFAULT_PLATFORM_FEATURES } from '../../common/constants/platform-features.constant.js';
import { CreatePlatformFeatureDto } from './dto/create-platform-feature.dto.js';
import { UpdatePlatformFeatureDto } from './dto/update-platform-feature.dto.js';

const FEATURE_KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;

@Injectable()
export class PlatformFeaturesService implements OnModuleInit {
  private readonly logger = new Logger(PlatformFeaturesService.name);

  constructor(
    @InjectModel(PlatformFeatureDefinition.name)
    private readonly featureModel: Model<PlatformFeatureDefinitionDocument>,
  ) {}

  async onModuleInit() {
    await this.seedDefaultFeatures();
  }

  /**
   * Idempotently seeds core platform features without overwriting admin modifications.
   */
  async seedDefaultFeatures(): Promise<void> {
    try {
      for (const seed of DEFAULT_PLATFORM_FEATURES) {
        await this.featureModel.findOneAndUpdate(
          { key: seed.key },
          { $setOnInsert: seed },
          { upsert: true, new: true },
        );
      }
      this.logger.log(
        `[PlatformFeatures] Verified ${DEFAULT_PLATFORM_FEATURES.length} default platform features.`,
      );
    } catch (err: any) {
      this.logger.error(`[PlatformFeatures] Failed to seed platform features: ${err.message}`);
    }
  }

  async listFeatures(filters?: {
    isActive?: boolean;
    category?: string;
  }): Promise<PlatformFeatureDefinitionDocument[]> {
    const query: Record<string, any> = {};
    if (filters?.isActive !== undefined) {
      query.isActive = filters.isActive;
    }
    if (filters?.category) {
      query.category = filters.category.trim().toLowerCase();
    }

    return this.featureModel.find(query).sort({ category: 1, key: 1 }).exec();
  }

  async getFeatureByKey(key: string): Promise<PlatformFeatureDefinitionDocument> {
    const normalizedKey = (key || '').trim().toLowerCase();
    const feature = await this.featureModel.findOne({ key: normalizedKey }).exec();
    if (!feature) {
      throw new NotFoundException(`Platform feature '${key}' not found.`);
    }
    return feature;
  }

  async createFeature(dto: CreatePlatformFeatureDto): Promise<PlatformFeatureDefinitionDocument> {
    const normalizedKey = (dto.key || '').trim().toLowerCase();
    if (!FEATURE_KEY_REGEX.test(normalizedKey)) {
      throw new BadRequestException(
        'Feature key must be lowercase snake_case starting with a letter (2-64 chars, a-z, 0-9, _).',
      );
    }

    const existing = await this.featureModel.findOne({ key: normalizedKey }).exec();
    if (existing) {
      throw new ConflictException(`Platform feature '${normalizedKey}' already exists.`);
    }

    const created = await this.featureModel.create({
      key: normalizedKey,
      name: dto.name.trim(),
      description: dto.description?.trim() || '',
      category: (dto.category || 'general').trim().toLowerCase(),
      isActive: dto.isActive ?? true,
    });

    this.logger.log(`[PlatformFeatures] Created new dynamic feature '${normalizedKey}'`);
    return created;
  }

  async updateFeature(
    key: string,
    dto: UpdatePlatformFeatureDto,
  ): Promise<PlatformFeatureDefinitionDocument> {
    const normalizedKey = (key || '').trim().toLowerCase();
    const feature = await this.featureModel.findOne({ key: normalizedKey }).exec();
    if (!feature) {
      throw new NotFoundException(`Platform feature '${key}' not found.`);
    }

    if (dto.name !== undefined) feature.name = dto.name.trim();
    if (dto.description !== undefined) feature.description = dto.description.trim();
    if (dto.category !== undefined) feature.category = dto.category.trim().toLowerCase();
    if (dto.isActive !== undefined) feature.isActive = dto.isActive;

    await feature.save();
    this.logger.log(`[PlatformFeatures] Updated feature '${normalizedKey}'`);
    return feature;
  }
}
