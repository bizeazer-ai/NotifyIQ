import { IsString, IsNotEmpty, IsOptional, IsBoolean, IsObject } from 'class-validator';

export class SendInteractiveFlowDto {
  @IsString()
  @IsNotEmpty()
  to: string;

  @IsString()
  @IsNotEmpty()
  flowId: string;

  @IsString()
  @IsNotEmpty()
  flowToken: string;

  @IsString()
  @IsOptional()
  ctaText?: string;

  @IsString()
  @IsOptional()
  headerText?: string;

  @IsString()
  @IsNotEmpty()
  bodyText: string;

  @IsString()
  @IsOptional()
  footerText?: string;

  @IsString()
  @IsOptional()
  flowAction?: 'navigate' | 'data_exchange';

  @IsString()
  @IsOptional()
  initialScreen?: string;

  @IsObject()
  @IsOptional()
  initialData?: Record<string, any>;

  @IsBoolean()
  @IsOptional()
  draftMode?: boolean;
}

