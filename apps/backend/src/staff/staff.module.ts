import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { EmailModule } from '../email/email.module.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';
import { WorkspaceRolesGuard } from '../common/guards/workspace-roles.guard.js';

@Module({
  imports: [DatabaseModule, EmailModule],
  controllers: [StaffController],
  providers: [StaffService, WorkspaceRolesGuard],
  exports: [StaffService],
})
export class StaffModule {}
