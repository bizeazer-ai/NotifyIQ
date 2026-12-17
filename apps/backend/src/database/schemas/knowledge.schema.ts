import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type KnowledgeDocument = Knowledge & Document;

@Schema({ timestamps: true })
export class Knowledge {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, index: true })
  docId: string; // Document grouping ID for chunks of the same file

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ required: true, enum: ['pdf', 'docx', 'yaml', 'json', 'csv', 'txt'], default: 'txt' })
  fileType: string;

  @Prop({ required: true, default: 0 })
  chunkIndex: number;

  @Prop({ required: true, trim: true })
  content: string;

  @Prop({ type: [Number], default: [] })
  embedding: number[]; // 768-dim Gemini gemini-embedding-001 vector

  @Prop({ trim: true, index: true })
  contentHash?: string; // SHA-256 hash of normalized content to prevent duplicate chunk ingestion

  @Prop({ type: String, trim: true, default: null, index: true })
  r2Key?: string | null; // Cloudflare R2 object key shared across chunks of the same uploaded document

  @Prop({ type: String, trim: true, default: null })
  originalFileName?: string | null;

  @Prop({ type: String, trim: true, default: null })
  mimeType?: string | null;

  @Prop({ type: Number, default: 0, min: 0 })
  fileSizeBytes?: number;

  @Prop({ type: String, enum: ['r2', 'inline', 'mock'], default: 'inline' })
  storageProvider?: 'r2' | 'inline' | 'mock';
}

export const KnowledgeSchema = SchemaFactory.createForClass(Knowledge);

// Create compound index for workspace and doc lookup
KnowledgeSchema.index({ workspaceId: 1, docId: 1 });
KnowledgeSchema.index({ workspaceId: 1, contentHash: 1 });
KnowledgeSchema.index({ workspaceId: 1, r2Key: 1 });
