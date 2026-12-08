import { Button, Card, Checkbox, Flex, Pagination, Typography } from 'antd';
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import AccountNotificationList from '../components/AccountNotificationList';
import { useAccountNotifications, useNotificationReadActions } from '../hooks/useAccountNotifications';

function AccountNotifications({ accountId }: { accountId: number }) {
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading, isError } = useAccountNotifications(accountId, page, unreadOnly);
  const { markAllRead } = useNotificationReadActions(accountId);

  return (
    <Card title="Tüm bildirimler">
      <Flex vertical gap={16}>
        <Flex wrap="wrap" gap={12} justify="space-between" align="center">
          <Checkbox
            checked={unreadOnly}
            onChange={({ target }) => {
              setUnreadOnly(target.checked);
              setPage(1);
            }}
          >
            Yalnızca okunmamışlar
          </Checkbox>
          <Button loading={markAllRead.isPending} onClick={() => {
            markAllRead.mutate(undefined, { onSuccess: () => setPage(1) });
          }}>
            Tümünü okundu işaretle
          </Button>
        </Flex>
        {markAllRead.isError && <Typography.Text type="danger" role="alert">Bildirimler güncellenemedi.</Typography.Text>}
        {isError && <Typography.Text type="danger" role="alert">Bildirimler yüklenemedi.</Typography.Text>}
        <AccountNotificationList accountId={accountId} items={data?.items ?? []} loading={isLoading} />
        {data && (data.total > data.pageSize || page > 1) && (
          <Pagination
            current={page}
            pageSize={data.pageSize}
            total={data.total}
            showSizeChanger={false}
            onChange={setPage}
          />
        )}
      </Flex>
    </Card>
  );
}

export default function AccountNotificationsPage() {
  const { user } = useAuth();
  return user ? <AccountNotifications key={user.id} accountId={user.id} /> : null;
}
