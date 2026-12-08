import { http } from './http';
import type { AccountNotificationsPage, AppNotification } from '../types/notification';

// En yeni 100 bildirim, yeniden eskiye
export async function listNotifications(workforceUserId: number): Promise<AppNotification[]> {
  const { data } = await http.get<AppNotification[]>('/notifications', { params: { workforceUserId } });
  return data;
}

export async function listAccountNotifications(page: number, unreadOnly: boolean) {
  const { data } = await http.get<AccountNotificationsPage>('/me/notifications', {
    params: { page, unreadOnly },
  });
  return data;
}

export async function getUnreadNotificationCount() {
  const { data } = await http.get<{ count: number }>('/me/notifications/unread-count');
  return data.count;
}

export async function markNotificationRead(id: number) {
  await http.patch(`/me/notifications/${id}/read`);
}

export async function markAllNotificationsRead() {
  await http.post('/me/notifications/read-all');
}
