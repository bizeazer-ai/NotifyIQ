import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

export type StaffInvitationDocument = StaffInvitation & Document;

@Schema({ timestamps: true })
export class StaffInvitation {
  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId: MongooseSchema.Types.ObjectId | string;

  @Prop({ required: true, type: String, lowercase: true, trim: true, index: true })
  email: string;

  @Prop({
    required: true,
    type: String,
    enum: ['owner', 'admin', 'agent', 'viewer'],
    default: 'agent',
  })
  role: 'owner' | 'admin' | 'agent' | 'viewer';

  @Prop({ required: true, type: String, unique: true, index: true })
  token: string;

  @Prop({
    required: true,
    type: String,
    enum: ['pending', 'accepted', 'expired', 'revoked'],
    default: 'pending',
    index: true,
  })
  status: 'pending' | 'accepted' | 'expired' | 'revoked';

  @Prop({ required: true, type: Date, index: true })
  expiresAt: Date;

  @Prop({ required: true, type: MongooseSchema.Types.ObjectId, ref: 'User' })
  invitedBy: MongooseSchema.Types.ObjectId | string;
}

export const StaffInvitationSchema = SchemaFactory.createForClass(StaffInvitation);

StaffInvitationSchema.index({ workspaceId: 1, email: 1, status: 1 });
