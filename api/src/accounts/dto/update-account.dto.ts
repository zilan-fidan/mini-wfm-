import { IsBoolean, IsByteLength, IsEnum, IsString, MinLength, ValidateIf } from 'class-validator';
import { AccountRole } from './create-account.dto';

export class UpdateAccountDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(AccountRole)
  role?: AccountRole;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(8)
  @IsByteLength(8, 72)
  password?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  revokeSessions?: boolean;
}
