import { skipToken, useQuery } from '@tanstack/react-query';
import { getWorkOrdersMap } from '../api/work-orders.api';

export function useWorkOrdersMap(bbox: string | null) {
  return useQuery({
    queryKey: ['work-orders', 'map', bbox],
    queryFn: bbox === null ? skipToken : ({ signal }) => getWorkOrdersMap(bbox, signal),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
  });
}
