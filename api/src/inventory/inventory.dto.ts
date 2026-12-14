import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';

class LocationDto {
  @ApiProperty()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;
}

class CatalogEntryDto {
  @ApiProperty({ maxLength: 50 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(50)
  code: string;

  @ApiProperty({ maxLength: 200 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CreateWarehouseDto extends CatalogEntryDto {
  @ApiProperty({ enum: ['CENTRAL', 'REGIONAL', 'VEHICLE'] })
  @IsIn(['CENTRAL', 'REGIONAL', 'VEHICLE'])
  type: string;

  @ApiPropertyOptional({ type: LocationDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => LocationDto)
  location?: LocationDto | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  teamId?: number | null;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}

export class WarehouseLinkDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  toWarehouseId: number;

  @ApiProperty({ minimum: 0.5, maximum: 72 })
  @IsNumber()
  @Min(0.5)
  @Max(72)
  transferHours: number;
}

export class UpdateWarehouseLinkDto extends PickType(WarehouseLinkDto, ['transferHours'] as const) {}

export class CreateMaterialDto extends CatalogEntryDto {
  @ApiProperty({ enum: ['PIECE', 'METER', 'KG'] })
  @IsIn(['PIECE', 'METER', 'KG'])
  unit: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isKit?: boolean;
}

export class UpdateMaterialDto extends PartialType(CreateMaterialDto) {}

class ComponentDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  componentId: number;

  @ApiProperty({ minimum: 0, exclusiveMinimum: true })
  @IsNumber()
  quantity: number;
}

export class ReplaceComponentsDto {
  @ApiProperty({ type: [ComponentDto] })
  @IsArray()
  @IsDefined({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ComponentDto)
  components: ComponentDto[];
}

export class ReplaceSubstitutesDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2147483647, { each: true })
  substituteIds: number[];
}
