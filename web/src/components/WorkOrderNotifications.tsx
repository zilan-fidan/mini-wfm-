import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { listWorkOrderNotifications } from '../api/notifications.api';
import { NOTIFICATION_TYPE_LABELS, type NotificationType, type WorkOrderNotificationEvent } from '../types/notification';
import './NotificationTable.css';

const columns: ColumnsType<WorkOrderNotificationEvent> = [
  {
    title: 'Tip',
    dataIndex: 'type',
    width: 110,
    render: (type: NotificationType) => (
      <span className={`notification-type--${type.toLowerCase()}`}>{NOTIFICATION_TYPE_LABELS[type] ?? type}</span>
    ),
  },
  { title: 'Bildirim ID', dataIndex: 'id', width: 120 },
  { title: 'Başlık', dataIndex: 'title', width: 260, ellipsis: true },
  {
    title: 'İçerik',
    dataIndex: 'body',
    ellipsis: { showTitle: false },
    render: (body: string) => <Typography.Text ellipsis={{ tooltip: body }}>{body}</Typography.Text>,
  },
  { title: 'Alıcı Sayısı', dataIndex: 'recipientCount', width: 120, align: 'right' },
  {
    title: 'Oluşturulma Tarihi',
    dataIndex: 'createdAt',
    width: 180,
    render: (value: string) => dayjs(value).format('DD-MM-YYYY HH:mm:ss'),
  },
];

// İş emri için gönderilen bildirimler; aynı olayın her alıcıya giden kopyaları tek satırda toplanır
export default function WorkOrderNotifications({ workOrderId }: { workOrderId: number }) {
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['notifications', 'work-order', workOrderId],
    queryFn: () => listWorkOrderNotifications(workOrderId),
  });

  if (isError) {
    return (
      <Alert
        type="error"
        showIcon
        message="Bildirimler yüklenemedi."
        action={<Button size="small" onClick={() => void refetch()}>Tekrar dene</Button>}
      />
    );
  }

  return (
    <Table<WorkOrderNotificationEvent>
      className="data-grid"
      rowKey="eventId"
      size="middle"
      loading={isFetching}
      columns={columns}
      dataSource={data}
      pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
      scroll={{ x: 1000 }}
      locale={{ emptyText: 'Bu iş emri için bildirim yok' }}
    />
  );
}
