import { IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreatePlatformFeatureDto {
  @ApiProperty({
    description: 'Unique lowercase snake_case feature slug (e.g. whatsapp_flows, priority_sla)',
    example: 'whatsapp_flows',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-z][a-z0-9_]{1,63}$/, {
    message: 'Feature key must be lowercase snake_case starting with a letter (2-64 chars, a-z, 0-9, _).',
  })
  key: string;

  @ApiProperty({ description: 'Human-readable feature display name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ description: 'Feature description shown in admin and upgrade prompts' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ description: 'Feature category (e.g. messaging, ai, developer, enterprise)', default: 'general' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  category?: string;

  @ApiPropertyOptional({ description: 'Whether this feature is currently active in the catalog', default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
