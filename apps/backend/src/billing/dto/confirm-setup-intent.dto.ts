import { IsBoolean, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ConfirmSetupIntentDto {
  @IsString()
  @IsNotEmpty()
  setupIntentId: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;
}

