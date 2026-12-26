import { Controller, Get, Delete, Param, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard.js';
import { AdminRbacGuard } from '../../common/guards/admin-rbac.guard.js';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator.js';
import { AdminAuditInterceptor } from '../../common/interceptors/admin-audit.interceptor.js';
import { AdminExecutionTracesService } from './admin-execution-traces.service.js';

@ApiTags('Admin / Execution Traces')
@ApiBearerAuth()
@UseGuards(AdminAuthGuard, AdminRbacGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('api/admin/execution-traces')
export class AdminExecutionTracesController {
  constructor(private readonly tracesService: AdminExecutionTracesService) {}

  @Get()
  @RequirePermissions('system:queue_view')
  @ApiOperation({ summary: 'List paginated execution flow traces with step previews and filters' })
  async listTraces(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('workspaceId') workspaceId?: string,
    @Query('category') category?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.tracesService.listTraces({
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 25,
      workspaceId,
      category,
      status,
      search,
      from,
      to,
    });
  }

  @Get('workspaces')
  @RequirePermissions('system:queue_view')
  @ApiOperation({ summary: 'List workspaces for execution trace filtering' })
  async getWorkspaces() {
    return this.tracesService.getWorkspacesFilterOptions();
  }

  @Get(':traceId')
  @RequirePermissions('system:queue_view')
  @ApiOperation({ summary: 'Get complete step-by-step execution flow trace with payloads and responses' })
  async getTrace(@Param('traceId') traceId: string) {
    return this.tracesService.getTraceById(traceId);
  }

  @Delete('cleanup')
  @RequirePermissions('system:queue_manage')
  @ApiOperation({ summary: 'Purge older execution debug traces' })
  async cleanup(@Query('olderThanHours') olderThanHours?: string) {
    return this.tracesService.cleanupTraces(
      olderThanHours ? parseFloat(olderThanHours) : undefined,
    );
  }
}
