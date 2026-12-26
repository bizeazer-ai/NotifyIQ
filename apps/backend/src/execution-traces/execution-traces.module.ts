import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ExecutionTraceService } from './execution-trace.service.js';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [ExecutionTraceService],
  exports: [ExecutionTraceService],
})
export class ExecutionTracesModule {}
