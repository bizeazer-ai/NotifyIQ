import { IsString, IsNotEmpty, Matches } from 'class-validator';

export class RegisterCloudPhoneDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{6}$/, { message: 'Two-step verification PIN must be exactly 6 digits' })
  pin: string;
}

