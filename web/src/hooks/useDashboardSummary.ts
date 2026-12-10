import { useQuery } from '@tanstack/react-query';
import { getDashboardSummary } from '../api/dashboard.api';

const DASHBOARD_REFRESH_MS = 5 * 60_000;

export function useDashboardSummary({ enabled = true, poll = false } = {}) {
  return useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: getDashboardSummary,
    enabled,
    staleTime: DASHBOARD_REFRESH_MS,
    refetchInterval: poll ? DASHBOARD_REFRESH_MS : false,
  });
}
