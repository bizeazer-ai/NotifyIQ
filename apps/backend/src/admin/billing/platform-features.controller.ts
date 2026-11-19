import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PlatformFeaturesService } from './platform-features.service.js';
import { CreatePlatformFeatureDto } from './dto/create-platform-feature.dto.js';
import { UpdatePlatformFeatureDto } from './dto/update-platform-feature.dto.js';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard.js';
import { AdminRbacGuard } from '../../common/guards/admin-rbac.guard.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { AdminAuditInterceptor } from '../../common/interceptors/admin-audit.interceptor.js';

@ApiTags('Admin / Platform Features')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard, AdminRbacGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('api/admin/billing/features')
export class PlatformFeaturesController {
  constructor(private readonly featuresService: PlatformFeaturesService) {}

  @Get()
  @RequirePermissions('billing:view')
  @ApiOperation({ summary: 'List all dynamic platform features in catalog' })
  async listFeatures(
    @Query('active') active?: string,
    @Query('category') category?: string,
  ) {
    const filters: { isActive?: boolean; category?: string } = {};
    if (active !== undefined) filters.isActive = active === 'true';
    if (category) filters.category = category;

    const features = await this.featuresService.listFeatures(filters);
    return {
      message: 'Platform features retrieved successfully',
      data: features,
    };
  }

  @Get(':key')
  @RequirePermissions('billing:view')
  @ApiOperation({ summary: 'Retrieve a specific platform feature by key' })
  async getFeature(@Param('key') key: string) {
    const feature = await this.featuresService.getFeatureByKey(key);
    return {
      message: 'Platform feature retrieved successfully',
      data: feature,
    };
  }

  @Post()
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Register a new dynamic platform feature at runtime' })
  async createFeature(@Body() dto: CreatePlatformFeatureDto) {
    const feature = await this.featuresService.createFeature(dto);
    return {
      message: `Platform feature '${feature.key}' created successfully`,
      data: feature,
    };
  }

  @Patch(':key')
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Update or toggle an existing platform feature' })
  async updateFeature(
    @Param('key') key: string,
    @Body() dto: UpdatePlatformFeatureDto,
  ) {
    const feature = await this.featuresService.updateFeature(key, dto);
    return {
      message: `Platform feature '${feature.key}' updated successfully`,
      data: feature,
    };
  }
}
