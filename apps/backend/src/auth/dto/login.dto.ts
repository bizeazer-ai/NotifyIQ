import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  password?: string;

  @IsString()
  @IsOptional()
  passwordLegacy?: string;

  @IsString()
  @IsOptional()
  workspaceId?: string;

  
  @IsString()
  @IsOptional()
  workspaceSlug?: string;
}
