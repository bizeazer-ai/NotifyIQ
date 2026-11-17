import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class LaunchCampaignDto {
  @IsString()
  @IsNotEmpty()
  templateName: string;

  @IsArray()
  @IsNotEmpty()
  contactIds: string[];

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsOptional()
  templateParameters?: any;
}
