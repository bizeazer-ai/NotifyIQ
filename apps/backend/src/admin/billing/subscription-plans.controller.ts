import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { SubscriptionPlansService } from './subscription-plans.service.js';
import { CreateSubscriptionPlanDto } from './dto/create-subscription-plan.dto.js';
import { UpdateSubscriptionPlanDto } from './dto/update-subscription-plan.dto.js';
import { UpdateWorkspaceStorageOverrideDto } from './dto/update-workspace-storage-override.dto.js';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard.js';
import { AdminRbacGuard } from '../../common/guards/admin-rbac.guard.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { AdminAuditInterceptor } from '../../common/interceptors/admin-audit.interceptor.js';

@ApiTags('Admin / Subscription Plans')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard, AdminRbacGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('api/admin/billing/plans')
export class SubscriptionPlansController {
  constructor(private readonly plansService: SubscriptionPlansService) {}

  @Get()
  @RequirePermissions('billing:view')
  @ApiOperation({ summary: 'List all subscription plan tiers' })
  async listPlans(
    @Query('active') active?: string,
    @Query('public') isPublic?: string,
  ) {
    const filters: any = {};
    if (active !== undefined) filters.isActive = active === 'true';
    if (isPublic !== undefined) filters.isPublic = isPublic === 'true';

    const plans = await this.plansService.listPlans(filters);
    return {
      message: 'Subscription plans retrieved successfully',
      data: plans,
    };
  }

  @Get(':planId')
  @RequirePermissions('billing:view')
  @ApiOperation({ summary: 'Retrieve details for a specific subscription plan' })
  async getPlan(@Param('planId') planId: string) {
    const plan = await this.plansService.getPlan(planId);
    return {
      message: 'Subscription plan retrieved successfully',
      data: plan,
    };
  }

  @Post()
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Create a new subscription plan tier' })
  async createPlan(@Body() dto: CreateSubscriptionPlanDto) {
    const plan = await this.plansService.createPlan(dto);
    return {
      message: 'Subscription plan created successfully',
      data: plan,
    };
  }

  @Put(':planId')
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Update an existing subscription plan tier' })
  async updatePlan(
    @Param('planId') planId: string,
    @Body() dto: UpdateSubscriptionPlanDto,
  ) {
    const plan = await this.plansService.updatePlan(planId, dto);
    return {
      message: 'Subscription plan updated successfully',
      data: plan,
    };
  }

  @Patch(':planId/toggle')
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Toggle active status of a subscription plan tier' })
  async togglePlan(@Param('planId') planId: string) {
    const plan = await this.plansService.togglePlan(planId);
    return {
      message: `Subscription plan ${plan.isActive ? 'activated' : 'deactivated'} successfully`,
      data: plan,
    };
  }

  @Patch('workspaces/:workspaceId/storage-override')
  @RequirePermissions('billing:credits')
  @ApiOperation({ summary: 'Set or clear a per-workspace storage quota override (bytes)' })
  async setWorkspaceStorageOverride(
    @Param('workspaceId') workspaceId: string,
    @Body() dto: UpdateWorkspaceStorageOverrideDto,
  ) {
    const result = await this.plansService.setWorkspaceStorageOverride(
      workspaceId,
      dto.storageLimitOverrideBytes ?? null,
    );
    return {
      message: 'Workspace storage limit override updated successfully',
      data: result,
    };
  }
}
