import { IsEmail, IsIn, IsNotEmpty, IsString } from 'class-validator';

export class InviteStaffDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsIn(['owner', 'admin', 'agent', 'viewer'])
  role: 'owner' | 'admin' | 'agent' | 'viewer';
}
