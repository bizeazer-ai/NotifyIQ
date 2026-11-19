import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type PlatformFeatureDefinitionDocument = PlatformFeatureDefinition & Document;

@Schema({ collection: 'platform_features', timestamps: true, versionKey: false })
export class PlatformFeatureDefinition {
  @Prop({
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    index: true,
    match: /^[a-z][a-z0-9_]{1,63}$/,
  })
  key: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ default: '', trim: true })
  description: string;

  @Prop({ default: 'general', trim: true, lowercase: true, index: true })
  category: string;

  @Prop({ default: true, index: true })
  isActive: boolean;
}

export const PlatformFeatureDefinitionSchema = SchemaFactory.createForClass(
  PlatformFeatureDefinition,
);

PlatformFeatureDefinitionSchema.index({ key: 1 }, { unique: true });
PlatformFeatureDefinitionSchema.index({ isActive: 1, category: 1 });
