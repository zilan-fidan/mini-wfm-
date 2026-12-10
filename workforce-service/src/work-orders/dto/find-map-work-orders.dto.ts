import type { FindAllWorkOrdersDto } from './find-all-work-orders.dto';

export type WorkOrderFilters = Pick<FindAllWorkOrdersDto, 'status' | 'priority' | 'teamId' | 'overdue'>;

export type FindMapWorkOrdersDto = WorkOrderFilters & {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
};
