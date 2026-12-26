import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { AdminExecutionTracesController } from './admin-execution-traces.controller.js';
import { AdminExecutionTracesService } from './admin-execution-traces.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AdminExecutionTracesController],
  providers: [AdminExecutionTracesService],
  exports: [AdminExecutionTracesService],
})
export class AdminExecutionTracesModule {}
