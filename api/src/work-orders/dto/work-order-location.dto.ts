import { ApiProperty } from '@nestjs/swagger';
import { IsLatitude, IsLongitude, IsNumber } from 'class-validator';

export class WorkOrderLocationDto {
  @ApiProperty({ example: 41.0082 })
  @IsNumber()
  @IsLatitude()
  latitude: number;

  @ApiProperty({ example: 28.9784 })
  @IsNumber()
  @IsLongitude()
  longitude: number;
}
