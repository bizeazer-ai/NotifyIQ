import { IsString, IsNotEmpty, IsOptional, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class TemplateButtonDto {
  @IsString()
  @IsNotEmpty()
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER' | 'FLOW';

  @IsString()
  @IsNotEmpty()
  text: string;

  @IsString()
  @IsOptional()
  value?: string;

  @IsString()
  @IsOptional()
  url?: string;

  @IsString()
  @IsOptional()
  phone_number?: string;

  @IsString()
  @IsOptional()
  flow_id?: string;

  @IsString()
  @IsOptional()
  flow_name?: string;

  @IsString()
  @IsOptional()
  flow_action?: 'navigate' | 'data_exchange';

  @IsString()
  @IsOptional()
  navigate_screen?: string;
}

export class CreateTemplateDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';

  @IsString()
  @IsNotEmpty()
  language: string;

  @IsString()
  @IsOptional()
  headerType?: 'NONE' | 'TEXT' | 'IMAGE' | 'DOCUMENT' | 'VIDEO';

  @IsString()
  @IsOptional()
  headerText?: string;

  @IsString()
  @IsOptional()
  headerUrl?: string;

  @IsString()
  @IsNotEmpty()
  bodyText: string;

  @IsString()
  @IsOptional()
  footerText?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => TemplateButtonDto)
  buttons?: TemplateButtonDto[];
}

