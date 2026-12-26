import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GeminiService } from './gemini.service.js';
import { Message, MessageDocument } from '../database/schemas/message.schema.js';
import { Conversation, ConversationDocument } from '../database/schemas/conversation.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';

@Injectable()
export class SentimentService {
  private readonly logger = new Logger(SentimentService.name);

  constructor(
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(Conversation.name) private readonly conversationModel: Model<ConversationDocument>,
    private readonly socketGateway: SocketGateway,
    private readonly geminiService: GeminiService,
  ) {}

  async analyzeMessageSentiment(messageId: string, text: string): Promise<string> {
    let sentiment: 'positive' | 'neutral' | 'negative' | 'urgent' = 'neutral';
    let confidenceScore = 0.5;

    // 1. Sanitize & Truncate user input (Prompt Injection Shielding)
    const sanitizedText = text.replace(/<[^>]*>/g, '').substring(0, 1000);

    const message = await this.messageModel.findById(messageId);
    const workspaceId = message?.workspaceId?.toString();

    try {
      const systemInstruction = `You are a sentiment classification AI. Classify the sentiment of a WhatsApp customer message strictly into one of: positive, neutral, negative, urgent. Also output a confidence score between 0.0 and 1.0.
Return JSON format: {"sentiment": "positive"|"neutral"|"negative"|"urgent", "score": 0.85}.`;

      const prompt = `Classify this customer message:\n"<user_message>${sanitizedText}</user_message>"`;
      const res = await this.geminiService.generateJson<{ sentiment: string; score?: number }>(
        prompt,
        systemInstruction,
        workspaceId ? { workspaceId, feature: 'sentiment' } : undefined,
      );

      if (res?.sentiment && ['positive', 'neutral', 'negative', 'urgent'].includes(res.sentiment.toLowerCase())) {
        sentiment = res.sentiment.toLowerCase() as any;
        confidenceScore = typeof res.score === 'number' && !isNaN(res.score) ? Math.min(1.0, Math.max(0.0, res.score)) : 0.85;
      } else {
        const fallback = this.fallbackKeywordSentiment(sanitizedText);
        sentiment = fallback.sentiment;
        confidenceScore = fallback.score;
      }
    } catch (err: any) {
      this.logger.warn(`[SentimentService] Gemini classification failed, using keyword fallback: ${err.message}`);
      const fallback = this.fallbackKeywordSentiment(sanitizedText);
      sentiment = fallback.sentiment;
      confidenceScore = fallback.score;
    }

    // 2. Fetch and Update Conversation thread with latest sentiment status
    if (message) {
      const conversation = await this.conversationModel.findById(message.conversationId);
      if (conversation) {
        conversation.sentiment = sentiment;
        (conversation as any).sentimentScore = confidenceScore;
        await conversation.save();

        // 3. Trigger Real-Time Socket.io Escalation Alerts for urgent/negative sentiment
        if (sentiment === 'negative' || sentiment === 'urgent') {
          this.logger.warn(`[SentimentService] Escalation triggered! Sentiment: ${sentiment} (${confidenceScore}) for workspace: ${message.workspaceId}`);
          this.socketGateway.emitToWorkspace(
            message.workspaceId.toString(),
            'escalation.alert',
            {
              messageId: message._id.toString(),
              conversationId: conversation._id.toString(),
              sentiment,
              confidenceScore,
              body: message.body,
              timestamp: new Date(),
            }
          );
        }
      }
    }

    return sentiment;
  }

  /**
   * Evaluates sentiment & generates user summary for a conversation taking into account chat history + current message
   */
  async analyzeConversationSentiment(
    workspaceId: string,
    conversationId: string,
    currentMessageText: string,
  ): Promise<'positive' | 'neutral' | 'negative' | 'urgent'> {
    let sentiment: 'positive' | 'neutral' | 'negative' | 'urgent' = 'neutral';
    let confidenceScore = 0.5;
    let userSummary: string | null = null;
    let suggestions: string[] = [];

    const conversation = await this.conversationModel.findById(conversationId);
    const existingSummary = conversation?.summary || '';

    try {
      // 1. Fetch last 15 messages of conversation for chat history context (lean projection)
      const msgQuery: any = this.messageModel
        .find({ conversationId })
        .sort({ createdAt: -1 })
        .limit(15);
      const selectedQuery = typeof msgQuery?.select === 'function' ? msgQuery.select('direction body') : msgQuery;
      const recentMessages =
        typeof selectedQuery?.lean === 'function'
          ? await selectedQuery.lean()
          : typeof selectedQuery?.exec === 'function'
            ? await selectedQuery.exec()
            : await selectedQuery;

      const historyFormatted = recentMessages
        .reverse()
        .map((m) => `${m.direction === 'inbound' ? 'Customer' : 'Assistant'}: ${m.body}`)
        .join('\n');

      const sanitizedCurrent = currentMessageText.replace(/<[^>]*>/g, '').substring(0, 1000);

      // Unified single prompt consolidating sentiment, conversation summary, and suggested replies
      const systemInstruction = `You are a customer conversation intelligence AI.
Analyze the customer's chat history and current message.
1) Generate a concise 2-3 sentence summary of the customer's overall intent, background, ongoing questions/issues ("userSummary").
2) Classify their overall sentiment strictly into one of: positive, neutral, negative, urgent ("sentiment"), with a confidence score between 0.0 and 1.0 ("score").
3) Suggest exactly 3 short, professional, and helpful replies that a support agent can send to the customer ("suggestions").
Return JSON format: {"userSummary": "...", "sentiment": "positive"|"neutral"|"negative"|"urgent", "score": 0.85, "suggestions": ["Suggestion 1", "Suggestion 2", "Suggestion 3"]}.`;

      const prompt = `Existing User Summary:\n${existingSummary || 'None'}\n\nRecent Chat History:\n${historyFormatted || 'No prior history'}\n\nCurrent Customer Message:\n"${sanitizedCurrent}"`;

      const res = await this.geminiService.generateJson<{ userSummary?: string; sentiment?: string; score?: number; suggestions?: string[] }>(
        prompt,
        systemInstruction,
        { workspaceId, feature: 'sentiment' },
      );

      if (res?.sentiment && ['positive', 'neutral', 'negative', 'urgent'].includes(res.sentiment.toLowerCase())) {
        sentiment = res.sentiment.toLowerCase() as any;
        confidenceScore = typeof res.score === 'number' && !isNaN(res.score) ? Math.min(1.0, Math.max(0.0, res.score)) : 0.85;
      } else {
        const fallback = this.fallbackKeywordSentiment(sanitizedCurrent);
        sentiment = fallback.sentiment;
        confidenceScore = fallback.score;
      }

      if (res?.userSummary) {
        userSummary = res.userSummary.trim();
      }

      if (res?.suggestions && Array.isArray(res.suggestions) && res.suggestions.length > 0) {
        suggestions = res.suggestions.slice(0, 3);
      }
    } catch (err: any) {
      this.logger.warn(`[SentimentService] Unified sentiment, summary & suggestions analysis failed, falling back: ${err.message}`);
      const fallback = this.fallbackKeywordSentiment(currentMessageText);
      sentiment = fallback.sentiment;
      confidenceScore = fallback.score;
    }

    // 2. Update Conversation record in database with new sentiment, user summary, and cached suggestions
    if (conversation) {
      conversation.sentiment = sentiment;
      (conversation as any).sentimentScore = confidenceScore;
      if (userSummary) {
        conversation.summary = userSummary;
      }
      if (suggestions.length > 0) {
        conversation.cachedSuggestions = suggestions;
      }

      if (sentiment === 'negative' || sentiment === 'urgent') {
        conversation.needsHumanIntervention = true;
        this.logger.warn(`[SentimentService] Escalation triggered! Sentiment: ${sentiment} (${confidenceScore}) for workspace: ${workspaceId}`);
        this.socketGateway.emitToWorkspace(workspaceId, 'escalation.alert', {
          conversationId,
          sentiment,
          confidenceScore,
          body: currentMessageText,
          timestamp: new Date(),
        });
      }

      await conversation.save();
    }

    return sentiment;
  }

  private fallbackKeywordSentiment(text: string): { sentiment: 'positive' | 'neutral' | 'negative' | 'urgent'; score: number } {
    const cleanText = text.toLowerCase();
    // Multilingual & Hindi/Hinglish token heuristics
    if (/\b(urgent|now|emergency|help|asap|critical|immediate|soon|fire|broken|jaldi|turant|madad|musibat|pareshan|rok|bachao)\b/i.test(cleanText)) {
      return { sentiment: 'urgent', score: 0.90 };
    }
    if (/\b(bad|poor|terrible|worst|useless|horrible|angry|waste|scam|fraud|cancel|refund|fail|error|wrong|kharab|kharaab|bekaar|bekar|ghatiya|dhokha|chor|loot|bakwas|gussa|wapas|galat|problem)\b/i.test(cleanText)) {
      return { sentiment: 'negative', score: 0.85 };
    }
    if (/\b(good|great|thanks|thank you|excellent|awesome|love|perfect|satisfy|appreciate|fine|resolved|yes|accha|achha|badhiya|badiya|shukriya|dhanyavad|dhanyawad|mast|sahi|shandar|theek)\b/i.test(cleanText)) {
      return { sentiment: 'positive', score: 0.85 };
    }
    return { sentiment: 'neutral', score: 0.50 };
  }
}

