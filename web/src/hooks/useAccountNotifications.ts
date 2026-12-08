import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getUnreadNotificationCount, listAccountNotifications, markAllNotificationsRead, markNotificationRead,
} from '../api/notifications.api';

const accountNotificationsKey = (accountId: number) => ['account-notifications', accountId];

export function useAccountNotifications(accountId: number, page = 1, unreadOnly = false, enabled = true) {
  return useQuery({
    queryKey: [...accountNotificationsKey(accountId), 'list', page, unreadOnly],
    queryFn: () => listAccountNotifications(page, unreadOnly),
    enabled,
  });
}

export function useUnreadNotificationCount(accountId: number) {
  return useQuery({
    queryKey: [...accountNotificationsKey(accountId), 'unread-count'],
    queryFn: getUnreadNotificationCount,
    refetchInterval: 30_000,
  });
}

export function useNotificationReadActions(accountId: number) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: accountNotificationsKey(accountId) });
  const markRead = useMutation({ mutationFn: markNotificationRead, onSuccess: refresh });
  const markAllRead = useMutation({ mutationFn: markAllNotificationsRead, onSuccess: refresh });
  return { markRead, markAllRead };
}
