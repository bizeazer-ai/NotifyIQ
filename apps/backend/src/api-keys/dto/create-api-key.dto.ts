import { IsString, IsNotEmpty, IsOptional, IsArray, IsNumber, Min, IsIn } from 'class-validator';
import { API_KEY_SCOPES } from '../../database/schemas/api-key.schema.js';

export class CreateApiKeyDto {
  @IsString()
  @IsNotEmpty({ message: 'API key name is required' })
  name: string;

  @IsArray()
  @IsIn(API_KEY_SCOPES, { each: true })
  @IsOptional()
  scopes?: string[];

  @IsNumber()
  @IsOptional()
  @Min(1)
  expiresInDays?: number;
}
