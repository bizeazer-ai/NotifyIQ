import { Injectable, Logger, Optional, ForbiddenException } from '@nestjs/common';
import { env } from '@notifyiq/config';
import { AiUsageService } from './ai-usage.service.js';

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly completionModel = 'gemini-3.5-flash-lite';
  private readonly embeddingModel = 'gemini-embedding-001';

  constructor(
    @Optional() private readonly aiUsageService?: AiUsageService,
  ) {}

  /**
   * Generates text completions using Google Gemini (gemini-3.5-flash-lite)
   */
  async generateCompletion(
    prompt: string,
    systemInstruction?: string,
    options?: { workspaceId?: string; feature?: string },
  ): Promise<string> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const estimatedPromptTokens = Math.ceil((prompt.length + (systemInstruction?.length || 0)) / 4);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedPromptTokens + 100);
    }

    if (isMock) {
      this.logger.debug('[GeminiService] Running in mock/dev mode. Generating mock text completion.');
      const mockResult = this.generateMockCompletion(prompt);
      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'reply',
          model: this.completionModel,
          promptTokens: estimatedPromptTokens,
          completionTokens: Math.ceil(mockResult.length / 4),
        });
      }
      return mockResult;
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.completionModel}:generateContent?key=${apiKey}`;

      const contents: any[] = [];
      if (systemInstruction) {
        contents.push({
          role: 'user',
          parts: [{ text: `[System Instruction]: ${systemInstruction}` }],
        });
      }
      contents.push({
        role: 'user',
        parts: [{ text: prompt }],
      });

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await response.json()) as any;
      if (!response.ok || !data.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error(data.error?.message || 'Gemini completion response invalid');
      }

      const resultText = data.candidates[0].content.parts[0].text.trim();
      this.logger.log(`[GeminiService] MetaData: `, data.usageMetadata);
      const promptTokens = data.usageMetadata?.promptTokenCount || estimatedPromptTokens;
      const completionTokens = data.usageMetadata?.candidatesTokenCount || Math.ceil(resultText.length / 4);

      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'reply',
          model: this.completionModel,
          promptTokens,
          completionTokens,
        });
      }

      return resultText;
    } catch (err: any) {
      if (err instanceof ForbiddenException) throw err;
      this.logger.error(`[GeminiService] Text completion error: ${err.message}. Falling back to mock.`);
      return this.generateMockCompletion(prompt);
    }
  }

  /**
   * Generates structured JSON responses using Google Gemini
   */
  async generateJson<T>(
    prompt: string,
    systemInstruction?: string,
    options?: { workspaceId?: string; feature?: string },
  ): Promise<T> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const estimatedPromptTokens = Math.ceil((prompt.length + (systemInstruction?.length || 0)) / 4);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedPromptTokens + 100);
    }

    if (isMock) {
      this.logger.debug('[GeminiService] Running in mock/dev mode. Generating mock JSON response.');
      const mockJson = this.generateMockJson<T>(prompt);
      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'chatbot',
          model: this.completionModel,
          promptTokens: estimatedPromptTokens,
          completionTokens: 80,
        });
      }
      return mockJson;
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.completionModel}:generateContent?key=${apiKey}`;

      const systemContext = systemInstruction
        ? `${systemInstruction}\nOutput valid strictly parsable RFC 8259 JSON without markdown fences.`
        : 'Output valid strictly parsable RFC 8259 JSON without markdown fences.';

      const contents = [
        {
          role: 'user',
          parts: [{ text: `[System]: ${systemContext}\n\n[User Input]:\n${prompt}` }],
        },
      ];

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          generationConfig: {
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await response.json()) as any;
      if (!response.ok || !data.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error(data.error?.message || 'Gemini JSON response invalid');
      }

      const rawText = data.candidates[0].content.parts[0].text.trim();
      const cleaned = rawText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      const parsed = JSON.parse(cleaned) as T;
      this.logger.log(`[GeminiService] MetaData JSON RESPONSE : `, data.usageMetadata);
      const promptTokens = data.usageMetadata?.promptTokenCount || estimatedPromptTokens;
      const completionTokens = data.usageMetadata?.candidatesTokenCount || Math.ceil(rawText.length / 4);

      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'chatbot',
          model: this.completionModel,
          promptTokens,
          completionTokens,
        });
      }

      return parsed;
    } catch (err: any) {
      if (err instanceof ForbiddenException) throw err;
      this.logger.error(`[GeminiService] JSON generation error: ${err.message}. Falling back to mock.`);
      return this.generateMockJson<T>(prompt);
    }
  }

  /**
   * Generates 768-dimensional vector embeddings using Google Gemini (gemini-embedding-001)
   */
  async generateEmbedding(
    text: string,
    options?: { workspaceId?: string; feature?: string },
  ): Promise<number[]> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const estimatedTokens = Math.ceil(text.length / 4);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedTokens);
    }

    if (isMock) {
      const mockVector = this.generateMockEmbedding(text);
      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'embedding',
          model: this.embeddingModel,
          promptTokens: estimatedTokens,
          completionTokens: 0,
        });
      }
      return mockVector;
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.embeddingModel}:embedContent?key=${apiKey}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: `models/${this.embeddingModel}`,
          content: {
            parts: [{ text }],
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data = (await response.json()) as any;
      if (!response.ok || !data.embedding?.values) {
        throw new Error(data.error?.message || 'Gemini embedding response invalid');
      }

      this.logger.log(`[GeminiService] Embedding MetaData: `, data.usageMetadata);

      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'embedding',
          model: this.embeddingModel,
          promptTokens: estimatedTokens,
          completionTokens: 0,
        });
      }

      return data.embedding.values;
    } catch (err: any) {
      if (err instanceof ForbiddenException) throw err;
      this.logger.error(`[GeminiService] Embedding error: ${err.message}. Falling back to mock 768-dim vector.`);
      return this.generateMockEmbedding(text);
    }
  }

  private generateMockCompletion(prompt: string): string {
    if (/sentiment/i.test(prompt)) {
      return JSON.stringify({ sentiment: 'positive', score: 0.92 });
    }
    if (/suggest|reply/i.test(prompt)) {
      return JSON.stringify({
        suggestions: [
          'Hello! How can I assist you today?',
          'Thanks for contacting support. We received your request.',
          'Sure! Let me check the details for you immediately.',
        ],
      });
    }
    return 'Thank you for reaching out to NotifyIQ customer support. We are happy to help you!';
  }

  private generateMockJson<T>(prompt: string): T {
    if (/sentiment/i.test(prompt)) {
      return { sentiment: 'positive', score: 0.95 } as T;
    }
    if (/suggest/i.test(prompt)) {
      return {
        suggestions: [
          'Thank you for reaching out! How can I help?',
          'We have received your query and will update you shortly.',
          'Please share your workspace ID so we can verify your account.',
        ],
      } as T;
    }
    return { success: true } as T;
  }

  private generateMockEmbedding(text: string): number[] {
    // Generate deterministic 768-dim mock vector based on string characters
    const vector = new Array(768).fill(0);
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (hash << 5) - hash + text.charCodeAt(i);
      hash |= 0;
    }
    for (let i = 0; i < 768; i++) {
      vector[i] = Math.sin(hash + i) * 0.5 + 0.5;
    }
    return vector;
  }
}
