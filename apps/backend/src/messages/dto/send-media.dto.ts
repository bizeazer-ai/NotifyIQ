import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SendMediaDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsIn(['image', 'document', 'video', 'audio'])
  type: 'image' | 'document' | 'video' | 'audio';

  @IsString()
  @IsNotEmpty()
  mediaUrl: string;

  @IsString()
  @IsOptional()
  caption?: string;

  @IsString()
  @IsOptional()
  filename?: string;

  @IsString()
  @IsOptional()
  mediaKey?: string;

  @IsString()
  @IsOptional()
  mimeType?: string;
}
