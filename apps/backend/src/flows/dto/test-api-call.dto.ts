import { Type } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class TestApiCallDto {
  @IsString()
  @IsOptional()
  @IsIn(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'get', 'post', 'put', 'patch', 'delete', 'head'])
  method?: string;

  @IsString()
  @IsNotEmpty()
  url: string;

  @IsString()
  @IsOptional()
  @IsIn(['none', 'bearer', 'api_key', 'basic', 'custom'])
  authType?: 'none' | 'bearer' | 'api_key' | 'basic' | 'custom';

  @IsString()
  @IsOptional()
  authToken?: string;

  @IsString()
  @IsOptional()
  apiKeyHeader?: string;

  @IsString()
  @IsOptional()
  apiKeyValue?: string;

  @IsString()
  @IsOptional()
  basicUsername?: string;

  @IsString()
  @IsOptional()
  basicPassword?: string;

  @IsObject()
  @IsOptional()
  headers?: Record<string, string>;

  @IsObject()
  @IsOptional()
  queryParams?: Record<string, string>;

  @IsOptional()
  body?: any;

  @Type(() => Number)
  @IsNumber()
  @Min(500)
  @Max(30000)
  @IsOptional()
  timeoutMs?: number;

  @IsObject()
  @IsOptional()
  responseMapping?: Record<string, string>;

  @IsObject()
  @IsOptional()
  responseMappings?: Record<string, string>;

  @IsString()
  @IsOptional()
  saveResponseAs?: string;

  @IsObject()
  @IsOptional()
  sampleVariables?: Record<string, any>;
}
