import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class SendTemplateDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsNotEmpty()
  templateName: string;

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsArray()
  @IsOptional()
  components?: any[];

  @IsString()
  @IsOptional()
  renderedBody?: string;

  @IsString()
  @IsOptional()
  mediaUrl?: string;
}
