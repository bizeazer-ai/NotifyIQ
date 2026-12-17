import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ResendVerificationDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  workspaceId?: string;

  @IsString()
  @IsOptional()
  workspaceSlug?: string;
}

