import { IsNumber, IsOptional, IsString } from 'class-validator';

export class RazorpayOrderDto {
  @IsNumber()
  @IsOptional()
  amount?: number;

  @IsString()
  @IsOptional()
  plan?: string;
}
