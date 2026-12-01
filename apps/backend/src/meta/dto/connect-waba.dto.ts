import { IsString, IsNotEmpty, IsOptional, Matches } from 'class-validator';

export class ConnectWabaDto {
  @IsString()
  @IsNotEmpty()
  workspaceId: string;

  @IsString()
  @IsNotEmpty()
  accessToken: string;

  @IsString()
  @IsNotEmpty()
  phoneNumberId: string;

  @IsString()
  @IsNotEmpty()
  businessAccountId: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'PIN must be a 6-digit numeric string' })
  pin?: string;
}
