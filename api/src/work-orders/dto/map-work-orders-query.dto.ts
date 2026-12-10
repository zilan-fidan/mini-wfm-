import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { ListWorkOrdersQueryDto } from './list-work-orders-query.dto';

export class MapWorkOrdersQueryDto extends PickType(ListWorkOrdersQueryDto, [
  'status', 'priority', 'teamId', 'overdue',
] as const) {
  @ApiProperty({ description: 'minLng,minLat,maxLng,maxLat', example: '29.00,40.97,29.05,41.01' })
  @IsString()
  bbox: string;
}
