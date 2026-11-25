import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class UpdateStaffRoleDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['owner', 'admin', 'agent', 'viewer'])
  role: 'owner' | 'admin' | 'agent' | 'viewer';
}
