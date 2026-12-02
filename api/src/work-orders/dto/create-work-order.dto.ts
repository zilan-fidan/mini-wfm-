import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, ValidateNested } from 'class-validator';
import { IsInTurkey, PointDto } from './point.dto';
import {IsString,IsNotEmpty,MaxLength,IsOptional,IsEnum, IsInt, Min,IsISO8601,} from 'class-validator';
import { Type } from 'class-transformer';
import { WorkOrderPriority } from '../enums/work-order-priority.enum';

export class CreateWorkOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsEnum(WorkOrderPriority)
  priority?: WorkOrderPriority;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  teamId?: number | null;

  @IsString()
  @IsNotEmpty()
  @IsISO8601({ strict: true, strictSeparator: true })
  dueAt: string;

  @ApiPropertyOptional({ type: PointDto, nullable: true })
  @IsOptional()
  @IsObject()
  @IsInTurkey()
  @ValidateNested()
  @Type(() => PointDto)
  location?: PointDto | null;

  @ApiPropertyOptional({ type: String, maxLength: 300, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;
}
