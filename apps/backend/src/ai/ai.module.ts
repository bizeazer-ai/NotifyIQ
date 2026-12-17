import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GeminiService } from './gemini.service.js';
import { DocumentParserService } from './document-parser.service.js';
import { ChunkingService } from './chunking.service.js';
import { SentimentService } from './sentiment.service.js';
import { WhisperService } from './whisper.service.js';
import { SuggestionsService } from './suggestions.service.js';
import { RagService } from './rag.service.js';
import { AiUsageService } from './ai-usage.service.js';
import { AiController } from './ai.controller.js';
import { MessagesModule } from '../messages/messages.module.js';
import { WorkspacesModule } from '../workspaces/workspaces.module.js';
import { StorageModule } from '../storage/storage.module.js';

@Module({
  imports: [DatabaseModule, MessagesModule, WorkspacesModule, StorageModule],
  controllers: [AiController],
  providers: [
    GeminiService,
    DocumentParserService,
    ChunkingService,
    SentimentService,
    WhisperService,
    SuggestionsService,
    RagService,
    AiUsageService,
  ],
  exports: [
    GeminiService,
    DocumentParserService,
    ChunkingService,
    SentimentService,
    WhisperService,
    SuggestionsService,
    RagService,
    AiUsageService,
  ],
})
export class AiModule {}
