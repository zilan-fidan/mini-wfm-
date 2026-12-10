import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { getLiveStaff } from '../api/staff-locations.api';

function subscribe(onVisibilityChange: () => void) {
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
}

function isVisible() {
  return document.visibilityState === 'visible';
}

export function useLiveStaff(showStaff: boolean, teamId?: number) {
  const visible = useSyncExternalStore(subscribe, isVisible);

  return useQuery({
    queryKey: ['live', 'staff', teamId],
    queryFn: ({ signal }) => getLiveStaff(teamId, signal),
    enabled: showStaff && visible,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });
}
