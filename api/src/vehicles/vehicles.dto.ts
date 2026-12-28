import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export const VEHICLE_TYPES = ['PICKUP_4X4', 'BUCKET_TRUCK', 'VAN', 'CAR', 'TRUCK'];
export const VEHICLE_STATUSES = ['IN_SERVICE', 'MAINTENANCE', 'OUT_OF_SERVICE'];

export class CreateVehicleDto {
  @ApiProperty({ example: '06 GBL 363', description: 'Boşluklar yok sayılır, büyük harfe çevrilir' })
  @IsString()
  @Matches(/\S/)
  @MaxLength(20)
  plate: string;

  @ApiProperty({ maxLength: 100 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name: string;

  @ApiProperty({ enum: VEHICLE_TYPES })
  @IsIn(VEHICLE_TYPES)
  type: string;

  @ApiPropertyOptional({ enum: VEHICLE_STATUSES, default: 'IN_SERVICE' })
  @IsOptional()
  @IsIn(VEHICLE_STATUSES)
  status?: string;

  @ApiPropertyOptional({ nullable: true, minimum: 0 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  odometerKm?: number | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 100 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(100)
  trackingDeviceId?: string | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 200 })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(200)
  contractor?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  teamId?: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Bağlı araç deposu' })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  warehouseId?: number | null;
}

export class UpdateVehicleDto extends PartialType(CreateVehicleDto) {}
