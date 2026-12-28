import type { WorkOrder } from './work-order';

export type NotificationType = 'WORK_ORDER_ASSIGNED' | 'WORK_ORDER_OVERDUE' | 'WORK_ORDER_COMMENTED' | 'WORK_ORDER_LOCATION_CHANGED';

export type AppNotification = {
  id: number;
  eventId: string;
  type: NotificationType;
  workforceUserId: number;
  title: string;
  body: string;
  createdAt: string;
};

// Bağlı iş emrinin özeti; iş emri silinmişse veya bilgi alınamadıysa null
export type NotificationWorkOrder = Pick<WorkOrder, 'id' | 'code' | 'title' | 'status' | 'priority' | 'isOverdue'> & {
  teamName: string | null;
};

export type WorkforceNotification = AppNotification & {
  entityType: 'WORK_ORDER' | 'LEAVE_REQUEST' | null;
  entityId: number | null;
  workOrder: NotificationWorkOrder | null;
};

export type AccountNotification = Omit<AppNotification, 'workforceUserId' | 'type'> & {
  type: NotificationType | 'LEAVE_REQUESTED' | 'LEAVE_DECIDED' | 'LEAVE_EXPIRED';
  readAt: string | null;
  entityType: 'WORK_ORDER' | 'LEAVE_REQUEST' | null;
  entityId: number | null;
};

export type AccountNotificationsPage = {
  items: AccountNotification[];
  total: number;
  page: number;
  pageSize: number;
};

export type WorkOrderNotificationEvent = {
  id: number;
  eventId: string;
  type: NotificationType;
  title: string;
  body: string;
  createdAt: string;
  recipientCount: number;
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  WORK_ORDER_ASSIGNED: 'Atama',
  WORK_ORDER_OVERDUE: 'Gecikme',
  WORK_ORDER_COMMENTED: 'Yorum',
  WORK_ORDER_LOCATION_CHANGED: 'Konum güncellemesi',
};
