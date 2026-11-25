import { Injectable, Logger, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { env } from '@notifyiq/config';
import { Message, MessageDocument } from '../database/schemas/message.schema.js';
import { SocketGateway } from '../socket/socket.gateway.js';

const ALLOWED_MIME_TYPES = new Set([
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/webm',
  'audio/m4a',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
]);

@Injectable()
export class WhisperService {
  private readonly logger = new Logger(WhisperService.name);

  constructor(
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    private readonly socketGateway: SocketGateway,
  ) {}

  /**
   * Transcribes an incoming voice note using OpenAI Whisper API
   */
  async transcribeAudio(
    messageId: string,
    audioBuffer: Buffer,
    fileName = 'audio.ogg',
    mimeType = 'audio/ogg',
  ): Promise<string> {
    if (!audioBuffer || audioBuffer.length === 0) {
      throw new BadRequestException('Audio buffer cannot be empty');
    }

    // Determine and validate MIME type
    const normalizedMime = (mimeType || 'audio/ogg').toLowerCase().split(';')[0]!.trim();
    if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      this.logger.warn(`[WhisperService] Rejected unsupported audio MIME type: ${normalizedMime}`);
      throw new BadRequestException(
        `Unsupported audio format '${normalizedMime}'. Supported audio formats: ogg, mpeg, mp3, wav, webm, m4a, mp4, aac`,
      );
    }

    const isMock = process.env.MOCK_SERVICES === 'true' || !env.OPENAI_API_KEY;
    let transcript = '';

    if (!isMock) {
      try {
        this.logger.log(`[WhisperService] Dispatching Whisper transcription request for message: ${messageId} (${audioBuffer.length} bytes, ${normalizedMime})`);

        const formData = new FormData();
        const blob = new Blob([audioBuffer as any], { type: normalizedMime });
        formData.append('file', blob, fileName);
        formData.append('model', 'whisper-1');

        const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.OPENAI_API_KEY || ''}`,
          },
          body: formData,
          signal: AbortSignal.timeout(15000),
        });

        const data = (await response.json()) as any;

        if (!response.ok || data.text === undefined) {
          this.logger.error(`[WhisperService] OpenAI API failed: ${JSON.stringify(data)}`);
          throw new ServiceUnavailableException(data.error?.message || 'Whisper API returned an error');
        }

        const rawText = (data.text || '').trim();
        transcript = rawText.length > 0 ? rawText : '[No audible speech detected]';
      } catch (err: any) {
        this.logger.error(`[WhisperService] Live transcription failed for message ${messageId}: ${err.message}`);
        // Zero silent hallucination: do NOT fallback to mock in production
        transcript = '[Audio transcription unavailable]';
      }
    } else {
      transcript = this.getMockTranscription();
      this.logger.log(`[WhisperService] Mock Mode. Message ${messageId} transcribed: "${transcript}"`);
    }

    // Update Message record with the transcription
    const message = await this.messageModel.findById(messageId);
    if (message) {
      message.body = transcript; // Overwrite body with transcription for index rendering
      await message.save();

      this.logger.log(`[WhisperService] Saved transcription for message ${messageId}`);

      this.socketGateway.emitToWorkspace(
        message.workspaceId.toString(),
        'message.transcript_updated',
        {
          messageId: message._id.toString(),
          conversationId: message.conversationId.toString(),
          transcript,
        },
      );
    }

    return transcript;
  }

  /**
   * Returns a standard mock transcription for local developers
   */
  private getMockTranscription(): string {
    const mocks = [
      'Hi team, I am calling regarding my invoice. Could you verify if the payment went through?',
      'Hello, Aarav here. The GST integration on Zynkrit is working perfectly now, thank you.',
      'Hello, I selected the credit card option on Razorpay but the payment gateway failed. Can you help?',
      'Please cancel my active growth subscription and delete my workspace details.',
    ];
    const index = Math.floor(Math.random() * mocks.length);
    return mocks[index]!;
  }
}
