export type NotificationType = 'WORK_ORDER_ASSIGNED' | 'WORK_ORDER_OVERDUE' | 'WORK_ORDER_COMMENTED';

export type AppNotification = {
  id: number;
  eventId: string;
  type: NotificationType;
  workforceUserId: number;
  title: string;
  body: string;
  createdAt: string;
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
