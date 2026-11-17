import { IsNotEmpty, IsString } from 'class-validator';

export class SendMessageDto {
  @IsString()
  @IsNotEmpty()
  to: string; // Recipient phone number in E.164 format (e.g. "+919876543210")

  @IsString()
  @IsNotEmpty()
  body: string;
}
