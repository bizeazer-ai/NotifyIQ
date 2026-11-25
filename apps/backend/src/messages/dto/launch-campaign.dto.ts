import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class LaunchCampaignDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsNotEmpty()
  templateName: string;

  @IsArray()
  @IsNotEmpty()
  contactIds: string[];

  @IsString()
  @IsOptional()
  languageCode?: string;

  @IsString()
  @IsOptional()
  campaignMode?: 'broadcast' | 'blast' | 'conversational_flow';

  @IsOptional()
  flow?: any;

  @IsOptional()
  templateParameters?: any;
}
