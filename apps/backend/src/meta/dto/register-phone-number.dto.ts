import { IsString, IsNotEmpty, IsOptional, Matches } from 'class-validator';

export class RegisterPhoneNumberDto {
  @IsString()
  @IsNotEmpty()
  phoneNumber: string;

  @IsString()
  @IsNotEmpty()
  displayName: string;

  @IsString()
  @IsOptional()
  countryCode?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'PIN must be a 6-digit numeric string' })
  pin?: string;
}
