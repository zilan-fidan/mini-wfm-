import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDefined, IsNumber, IsString, Max, Min, IsPositive } from 'class-validator';
import { WorkOrderFiltersDto } from './list-work-orders-query.dto';

function queryNumber(value: unknown) {
  return typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
}

export class MapWorkOrdersQueryDto extends WorkOrderFiltersDto {
  @ApiProperty({ description: 'minLng,minLat,maxLng,maxLat', example: '29.00,40.97,29.05,41.01' })
  @IsString()
  bbox: string;
}

export class RadiusQueryDto {
  @ApiPropertyOptional({ description: 'Metre cinsinden arama yarıçapı', default: 5000, maximum: 50000 })
  @Transform(({ value }) => queryNumber(value))
  @IsNumber()
  @IsPositive()
  @Max(50000)
  radius = 5000;
}

export class NearbyWorkOrdersQueryDto extends RadiusQueryDto {
  @ApiProperty({ minimum: -90, maximum: 90 })
  @IsDefined()
  @Transform(({ value }) => queryNumber(value))
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty({ minimum: -180, maximum: 180 })
  @IsDefined()
  @Transform(({ value }) => queryNumber(value))
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;
}
