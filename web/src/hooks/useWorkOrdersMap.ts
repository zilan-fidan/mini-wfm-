import { skipToken, useQuery } from '@tanstack/react-query';
import { getWorkOrdersMap } from '../api/work-orders.api';

import type { WorkOrdersMapFilters } from '../types/work-order';

export function useWorkOrdersMap(bbox: string | null, filters: WorkOrdersMapFilters) {
  return useQuery({
    queryKey: ['work-orders', 'map', bbox, filters],
    queryFn: bbox === null ? skipToken : ({ signal }) => getWorkOrdersMap(bbox, filters, signal),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
  });
}
