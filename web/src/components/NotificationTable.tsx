import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Empty, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { Link } from 'react-router';
import { listNotifications } from '../api/notifications.api';
import type { NotificationType, WorkforceNotification } from '../types/notification';
import type { WorkOrderPriority } from '../types/work-order';
import { PRIORITY_LABELS, STATUS_LABELS } from '../utils/work-order';
import './NotificationTable.css';

const TYPE_LABELS: Record<NotificationType, string> = {
  WORK_ORDER_ASSIGNED: 'Atama',
  WORK_ORDER_OVERDUE: 'Gecikme',
  WORK_ORDER_COMMENTED: 'Yorum',
};

// Sinyal çubuğu: öncelik arttıkça dolu çubuk sayısı artar
const PRIORITY_LEVEL: Record<WorkOrderPriority, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, URGENT: 4 };

const EMPTY = <Typography.Text type="secondary">—</Typography.Text>;

function PriorityBars({ priority }: { priority: WorkOrderPriority }) {
  const level = PRIORITY_LEVEL[priority];
  return (
    <span className="notification-priority">
      <span className="notification-priority__bars" aria-hidden="true">
        {[1, 2, 3, 4].map((bar) => (
          <span key={bar} className={bar <= level ? `is-on is-level-${level}` : undefined} />
        ))}
      </span>
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

const columns: ColumnsType<WorkforceNotification> = [
  {
    title: 'Tip',
    dataIndex: 'type',
    width: 110,
    render: (type: NotificationType) => (
      <span className={`notification-type notification-type--${type.toLowerCase()}`}>{TYPE_LABELS[type] ?? type}</span>
    ),
  },
  {
    title: 'Bildirim ID',
    dataIndex: 'id',
    width: 130,
    render: (id: number, { workOrder }) => workOrder
      ? <Link className="notification-id" to={`/work-orders/${workOrder.id}`}>{id}</Link>
      : id,
  },
  {
    title: 'Durum',
    key: 'status',
    width: 150,
    render: (_, { workOrder }) => workOrder ? STATUS_LABELS[workOrder.status] : EMPTY,
  },
  {
    title: 'İş Emri',
    key: 'workOrder',
    width: 160,
    render: (_, { workOrder }) => workOrder?.code ?? EMPTY,
  },
  {
    title: 'Başlık',
    dataIndex: 'title',
    ellipsis: { showTitle: true },
  },
  {
    title: 'Öncelik',
    key: 'priority',
    width: 140,
    render: (_, { workOrder }) => workOrder ? <PriorityBars priority={workOrder.priority} /> : EMPTY,
  },
  {
    title: 'Oluşturulma Tarihi',
    dataIndex: 'createdAt',
    width: 190,
    render: (createdAt: string) => dayjs(createdAt).format('DD-MM-YYYY HH:mm:ss'),
  },
  {
    title: 'Ekip',
    key: 'team',
    width: 180,
    render: (_, { workOrder }) => workOrder?.teamName ?? EMPTY,
  },
];

export default function NotificationTable({ workforceUserId }: { workforceUserId: number }) {
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['notifications', workforceUserId],
    queryFn: () => listNotifications(workforceUserId),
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
    <Table
      className="notification-table"
      rowKey="id"
      size="middle"
      loading={isFetching}
      columns={columns}
      dataSource={data}
      scroll={{ x: 1100 }}
      pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
      rowClassName={(_, index) => (index % 2 ? 'notification-table__row--alt' : '')}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Bildirim yok" /> }}
    />
  );
}
