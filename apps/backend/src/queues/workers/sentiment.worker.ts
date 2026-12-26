import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { QueueService, QueueName, UnifiedWorker } from '../queue.service.js';
import { SentimentService } from '../../ai/sentiment.service.js';

@Injectable()
export class SentimentWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SentimentWorker.name);
  private worker: UnifiedWorker;

  constructor(
    private readonly queueService: QueueService,
    private readonly sentimentService: SentimentService,
  ) {}

  onModuleInit() {
    this.worker = this.queueService.createWorker(
      QueueName.SENTIMENT_ANALYSIS,
      async (job: any) => {
        const { messageId, text } = job.data;

        if (!messageId || !text) {
          return;
        }

        const sentiment = await this.sentimentService.analyzeMessageSentiment(messageId, text);
        return { messageId, sentiment };
      },
      {
        concurrency: 10,
      },
    );

    this.worker.on('failed', (job: any, err: any) => {
      this.logger.error(`Sentiment analysis failed for job ${job?.id}: ${err?.message || err}`);
    });
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close();
    }
  }
}
