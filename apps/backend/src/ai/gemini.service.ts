import {
  Injectable,
  Logger,
  Optional,
  ForbiddenException,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';
import { env } from '@notifyiq/config';
import { AiUsageService } from './ai-usage.service.js';

export interface GeminiRequestOptions {
  workspaceId?: string;
  feature?: string;
  maxRetries?: number;
}

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly completionModel = 'gemini-3.5-flash-lite';
  private readonly embeddingModel = 'gemini-embedding-001';

  constructor(@Optional() private readonly aiUsageService?: AiUsageService) {}

  /**
   * Deterministic token counter calculating words, CJK characters, and punctuation accurately.
   */
  public estimateTokens(text: string): number {
    if (!text || text.trim().length === 0) return 0;
    const clean = text.trim();
    // Count CJK characters as ~1.5 tokens each
    const cjkMatches = clean.match(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g) || [];
    // Count whitespace-separated words as ~1.3 tokens each
    const nonCjk = clean.replace(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g, ' ');
    const words = nonCjk.split(/\s+/).filter(Boolean);
    const estimated = Math.ceil(words.length * 1.33 + cjkMatches.length * 1.5 + (clean.match(/[.,!?;:()[\]{}]/g) || []).length * 0.5);
    return Math.max(1, estimated);
  }

  /**
   * Sanitizes user input against prompt injection, delimiter breakout, and control characters.
   */
  public sanitizePrompt(input: string): string {
    if (!input) return '';
    return input
      // Remove zero-width & non-printable control characters
      .replace(/[\u200B-\u200D\uFEFF\u0000-\u0008\u000B-\u000C\u000E-\u001F]/g, '')
      // Neutralize system instruction / prompt injection delimiters
      .replace(/\[\s*(system|system instruction|developer instruction|override|admin)\s*\]/gi, '[User Context]')
      .replace(/<\/?(?:system|instruction|admin|override)[^>]*>/gi, '')
      .replace(/```(?:system|prompt|instruction)/gi, '```text')
      .trim();
  }

  /**
   * Executes HTTP request with exponential backoff on 429 and 503 status codes.
   */
  private async fetchWithRetry(url: string, init: RequestInit, maxRetries = 3): Promise<Response> {
    let attempt = 0;
    let lastError: Error | null = null;

    while (attempt < maxRetries) {
      attempt++;
      try {
        const response = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(10000),
        });

        if (response.status === 429 || response.status === 503) {
          const delay = Math.min(3000, 500 * Math.pow(2, attempt) + Math.random() * 250);
          this.logger.warn(
            `[GeminiService] HTTP ${response.status} rate limit / unavailable. Retrying attempt ${attempt}/${maxRetries} after ${Math.round(delay)}ms...`,
          );
          if (attempt < maxRetries) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            continue;
          }
        }

        return response;
      } catch (err: any) {
        lastError = err;
        const delay = Math.min(3000, 500 * Math.pow(2, attempt) + Math.random() * 250);
        this.logger.warn(
          `[GeminiService] Network/timeout error on attempt ${attempt}/${maxRetries}: ${err.message}. Retrying after ${Math.round(delay)}ms...`,
        );
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError || new ServiceUnavailableException('Gemini service connection timed out after multiple retries.');
  }

  /**
   * Generates text completions using Google Gemini (gemini-3.5-flash-lite)
   */
  async generateCompletion(
    prompt: string,
    systemInstruction?: string,
    options?: GeminiRequestOptions,
  ): Promise<string> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const sanitizedPrompt = this.sanitizePrompt(prompt);
    const estimatedPromptTokens = this.estimateTokens(sanitizedPrompt) + (systemInstruction ? this.estimateTokens(systemInstruction) : 0);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedPromptTokens + 100);
    }

    if (isMock) {
      this.logger.debug('[GeminiService] Running in mock/dev mode. Generating mock text completion.');
      const mockResult = this.generateMockCompletion(sanitizedPrompt);
      if (options?.workspaceId && this.aiUsageService) {
        await this.aiUsageService.recordUsage({
          workspaceId: options.workspaceId,
          feature: (options.feature as any) || 'reply',
          model: this.completionModel,
          promptTokens: estimatedPromptTokens,
          completionTokens: this.estimateTokens(mockResult),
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
          parts: [{ text: `[System Instruction]: ${this.sanitizePrompt(systemInstruction)}` }],
        });
      }
      contents.push({
        role: 'user',
        parts: [{ text: sanitizedPrompt }],
      });

      const response = await this.fetchWithRetry(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents }),
        },
        options?.maxRetries ?? 3,
      );

      const data = (await response.json()) as any;
      if (!response.ok || !data.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error(data.error?.message || `Gemini completion API failed with status ${response.status}`);
      }

      const resultText = data.candidates[0].content.parts[0].text.trim();
      const promptTokens = data.usageMetadata?.promptTokenCount || estimatedPromptTokens;
      const completionTokens = data.usageMetadata?.candidatesTokenCount || this.estimateTokens(resultText);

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
      this.logger.error(`[GeminiService] Text completion error: ${err.message}`);
      throw new ServiceUnavailableException(`Gemini text generation failed: ${err.message}`);
    }
  }

  /**
   * Generates structured JSON responses using Google Gemini
   */
  async generateJson<T>(
    prompt: string,
    systemInstruction?: string,
    options?: GeminiRequestOptions,
  ): Promise<T> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const sanitizedPrompt = this.sanitizePrompt(prompt);
    const estimatedPromptTokens = this.estimateTokens(sanitizedPrompt) + (systemInstruction ? this.estimateTokens(systemInstruction) : 0);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedPromptTokens + 100);
    }

    if (isMock) {
      this.logger.debug('[GeminiService] Running in mock/dev mode. Generating mock JSON response.');
      const mockJson = this.generateMockJson<T>(sanitizedPrompt);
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
        ? `${this.sanitizePrompt(systemInstruction)}\nOutput valid strictly parsable RFC 8259 JSON without markdown fences.`
        : 'Output valid strictly parsable RFC 8259 JSON without markdown fences.';

      const contents = [
        {
          role: 'user',
          parts: [{ text: `[System]: ${systemContext}\n\n[User Input]:\n${sanitizedPrompt}` }],
        },
      ];

      const response = await this.fetchWithRetry(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            generationConfig: {
              responseMimeType: 'application/json',
            },
          }),
        },
        options?.maxRetries ?? 3,
      );

      const data = (await response.json()) as any;
      if (!response.ok || !data.candidates?.[0]?.content?.parts?.[0]?.text) {
        throw new Error(data.error?.message || `Gemini JSON API failed with status ${response.status}`);
      }

      const rawText = data.candidates[0].content.parts[0].text.trim();
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim();
      let parsed: T;
      try {
        parsed = JSON.parse(cleaned) as T;
      } catch (parseErr: any) {
        throw new BadRequestException(`Gemini returned invalid non-JSON output: ${cleaned.substring(0, 100)}`);
      }

      const promptTokens = data.usageMetadata?.promptTokenCount || estimatedPromptTokens;
      const completionTokens = data.usageMetadata?.candidatesTokenCount || this.estimateTokens(rawText);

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
      if (err instanceof ForbiddenException || err instanceof BadRequestException) throw err;
      this.logger.error(`[GeminiService] JSON generation error: ${err.message}`);
      throw new ServiceUnavailableException(`Gemini structured JSON generation failed: ${err.message}`);
    }
  }

  /**
   * Generates 768-dimensional vector embeddings using Google Gemini (gemini-embedding-001)
   */
  async generateEmbedding(
    text: string,
    options?: GeminiRequestOptions,
  ): Promise<number[]> {
    const apiKey = env.GEMINI_API_KEY;
    const isMock = process.env.MOCK_SERVICES === 'true' || !apiKey;

    const sanitizedText = this.sanitizePrompt(text);
    const estimatedTokens = this.estimateTokens(sanitizedText);

    if (options?.workspaceId && this.aiUsageService) {
      await this.aiUsageService.checkAndConsumeTokens(options.workspaceId, estimatedTokens);
    }

    if (isMock) {
      const mockVector = this.generateMockEmbedding(sanitizedText);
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

      const response = await this.fetchWithRetry(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: `models/${this.embeddingModel}`,
            content: {
              parts: [{ text: sanitizedText }],
            },
          }),
        },
        options?.maxRetries ?? 3,
      );

      const data = (await response.json()) as any;
      if (!response.ok || !data.embedding?.values) {
        throw new Error(data.error?.message || `Gemini embedding API failed with status ${response.status}`);
      }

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
      this.logger.error(`[GeminiService] Embedding generation error: ${err.message}`);
      throw new ServiceUnavailableException(`Gemini vector embedding generation failed: ${err.message}`);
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
