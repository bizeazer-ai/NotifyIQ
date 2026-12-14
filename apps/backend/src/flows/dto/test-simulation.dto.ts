import { IsString, IsOptional, IsObject } from 'class-validator';

export class TestSimulationDto {
  @IsString()
  @IsOptional()
  inputMessage?: string;

  @IsString()
  @IsOptional()
  sentiment?: string;

  @IsString()
  @IsOptional()
  flowId?: string;

  @IsString()
  @IsOptional()
  recipientPhone?: string;

  @IsString()
  @IsOptional()
  recipientName?: string;

  @IsObject()
  @IsOptional()
  variables?: Record<string, any>;

  @IsObject()
  @IsOptional()
  context?: Record<string, any>;

  @IsString()
  @IsOptional()
  awaitingNodeId?: string;

  @IsString()
  @IsOptional()
  buttonId?: string;
}
