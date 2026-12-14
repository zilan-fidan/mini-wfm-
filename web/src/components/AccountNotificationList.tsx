import { Button, Flex, List, Typography } from 'antd';
import { useNavigate } from 'react-router';
import { useNotificationReadActions } from '../hooks/useAccountNotifications';
import type { AccountNotification } from '../types/notification';
import { formatDateTime } from '../utils/date';

type Props = {
  accountId: number;
  items: AccountNotification[];
  loading: boolean;
  onNavigate?: () => void;
};

export default function AccountNotificationList({ accountId, items, loading, onNavigate }: Props) {
  const navigate = useNavigate();
  const { markRead } = useNotificationReadActions(accountId);

  function openNotification(notification: AccountNotification) {
    markRead.mutate(notification.id, {
      onSuccess: () => {
        if (notification.entityType === 'WORK_ORDER' && notification.entityId !== null) {
          onNavigate?.();
          navigate(`/work-orders/${notification.entityId}`);
        } else if (notification.entityType === 'LEAVE_REQUEST' && notification.entityId !== null) {
          onNavigate?.();
          navigate(`/leaves/${notification.entityId}`);
        }
      },
    });
  }

  return (
    <>
      {markRead.isError && <Typography.Text type="danger" role="alert">Bildirim okundu işaretlenemedi.</Typography.Text>}
      <List
        size="small"
        loading={loading}
        dataSource={items}
        locale={{ emptyText: 'Bildirim yok' }}
        renderItem={(notification) => (
          <List.Item style={{ paddingInline: 0 }}>
            <Button
              type="text"
              block
              style={{ height: 'auto', whiteSpace: 'normal', textAlign: 'start', justifyContent: 'start' }}
              disabled={markRead.isPending}
              onClick={() => openNotification(notification)}
            >
              <Flex vertical align="start" gap={2}>
                <Typography.Text strong={notification.readAt === null}>{notification.title}</Typography.Text>
                <Typography.Text>{notification.body}</Typography.Text>
                <Typography.Text type="secondary">{formatDateTime(notification.createdAt)}</Typography.Text>
              </Flex>
            </Button>
          </List.Item>
        )}
      />
    </>
  );
}
