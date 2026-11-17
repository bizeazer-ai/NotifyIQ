import { IsBoolean, IsOptional } from 'class-validator';

export class CreateSetupIntentDto {
  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}

