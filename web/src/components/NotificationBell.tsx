import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Flex, Popover, Typography } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAccountNotifications, useNotificationReadActions, useUnreadNotificationCount } from '../hooks/useAccountNotifications';
import { formatNotificationBadge } from '../utils/notification-badge';
import AccountNotificationList from './AccountNotificationList';

export default function NotificationBell({ accountId }: { accountId: number }) {
  const [open, setOpen] = useState(false);
  const { data: count = 0 } = useUnreadNotificationCount(accountId);
  const list = useAccountNotifications(accountId, 1, false, open);
  const { markAllRead } = useNotificationReadActions(accountId);
  const badge = formatNotificationBadge(count);

  return (
    <Popover
      title="Bildirimler"
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      content={
        <Flex vertical gap={8} style={{ width: 'min(360px, calc(100vw - 48px))' }}>
          <Button size="small" onClick={() => markAllRead.mutate()} loading={markAllRead.isPending}>
            Tümünü okundu işaretle
          </Button>
          {markAllRead.isError && <Typography.Text type="danger" role="alert">Bildirimler güncellenemedi.</Typography.Text>}
          {list.isError && <Typography.Text type="danger" role="alert">Bildirimler yüklenemedi.</Typography.Text>}
          <div style={{ maxHeight: 'min(420px, 55vh)', overflowY: 'auto' }}>
            <AccountNotificationList
              accountId={accountId}
              items={list.data?.items ?? []}
              loading={list.isLoading}
              onNavigate={() => setOpen(false)}
            />
          </div>
          <Link to="/me/notifications" onClick={() => setOpen(false)}>Tüm bildirimler</Link>
        </Flex>
      }
    >
      <Button
        type="text"
        aria-label={count ? `Bildirimler, ${count} okunmamış` : 'Bildirimler'}
        aria-expanded={open}
        title="Bildirimler"
        icon={<Badge count={badge}><BellOutlined /></Badge>}
      />
    </Popover>
  );
}
