import { http } from './http';
import type { AccountNotificationsPage, WorkOrderNotificationEvent, WorkforceNotification } from '../types/notification';

// En yeni 100 bildirim, yeniden eskiye; iş emrine bağlı olanlarda iş emri özeti bulunur
export async function listNotifications(workforceUserId: number): Promise<WorkforceNotification[]> {
  const { data } = await http.get<WorkforceNotification[]>('/notifications', { params: { workforceUserId } });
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

// İş emrinin ürettiği bildirimler; olay başına tek satır, alıcı sayısıyla
export async function listWorkOrderNotifications(workOrderId: number): Promise<WorkOrderNotificationEvent[]> {
  const { data } = await http.get<WorkOrderNotificationEvent[]>(`/notifications/work-orders/${workOrderId}`);
  return data;
}
