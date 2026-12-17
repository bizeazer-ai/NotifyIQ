import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, Min, ValidateIf } from 'class-validator';

export class UpdateWorkspaceStorageOverrideDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'Override storage limit in bytes for this workspace, or null to reset to plan default',
  })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsNumber()
  @Min(0)
  storageLimitOverrideBytes: number | null;
}
