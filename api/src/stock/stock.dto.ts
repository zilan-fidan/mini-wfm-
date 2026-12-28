import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsPositive, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

class MovementDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  materialId: number;

  @ApiProperty({ minimum: 0, exclusiveMinimum: true, maximum: 1_000_000_000, description: 'En çok altı ondalık basamak' })
  @IsNumber()
  @IsPositive()
  @Max(1_000_000_000)
  quantity: number;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class WarehouseMovementDto extends MovementDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  warehouseId: number;
}

export class TransferDto extends MovementDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  fromWarehouseId: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  toWarehouseId: number;
}

class PaginationDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class WarehouseStockQuery extends PaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  hideZero?: 'true' | 'false';
}

const movementTypes = ['IN', 'OUT', 'TRANSFER', 'CONSUME'];
const dateFilter = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export class MovementsQuery extends PaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  warehouseId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  materialId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  workOrderId?: number;

  @ApiPropertyOptional({ enum: movementTypes })
  @IsOptional()
  @IsIn(movementTypes)
  type?: string;

  @ApiPropertyOptional({ description: 'İstanbul takvim tarihi veya saat dilimi içeren ISO 8601 zamanı' })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(dateFilter)
  from?: string;

  @ApiPropertyOptional({ description: 'İstanbul takvim tarihi veya saat dilimi içeren ISO 8601 zamanı' })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(dateFilter)
  to?: string;
}
