import { useQuery } from '@tanstack/react-query';
import { Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { listTeamOptions } from '../api/teams.api';
import type { WorkOrderHistoryItem } from '../types/work-order';
import { buildStatusMovements, formatDuration, type StatusMovement } from '../utils/status-movements';
import { StatusIndicator } from './WorkOrderTags';

const dateTime = (value: string) => dayjs(value).format('DD-MM-YYYY HH:mm:ss');
const EMPTY = <Typography.Text type="secondary">—</Typography.Text>;

type Props = { history: WorkOrderHistoryItem[] | undefined; loading: boolean };

// Durum geçmişi: her satır bir durum değişikliği ve o durumda ne kadar kalındığı
export default function WorkOrderStatusMovements({ history, loading }: Props) {
  const teams = useQuery({
    queryKey: ['teams', 'options'],
    queryFn: ({ signal }) => listTeamOptions(signal),
    staleTime: 5 * 60 * 1000,
  });
  const teamNames = useMemo(
    () => new Map((teams.data ?? []).map(({ value, label }) => [value, label])),
    [teams.data],
  );
  // "Sürüyor" satırının süresi sayfanın yüklendiği ana göre hesaplanır
  const rows = useMemo(() => buildStatusMovements(history ?? [], new Date()), [history]);

  const columns: ColumnsType<StatusMovement> = [
    {
      title: 'Önceki Durum',
      dataIndex: 'fromStatus',
      width: 170,
      render: (status: StatusMovement['fromStatus']) => (status ? <StatusIndicator status={status} /> : EMPTY),
    },
    {
      title: 'Sonraki Durum',
      dataIndex: 'toStatus',
      width: 170,
      render: (status: StatusMovement['toStatus']) => <StatusIndicator status={status} />,
    },
    { title: 'Durum Başlangıcı', dataIndex: 'startAt', width: 170, render: dateTime },
    {
      title: 'Durum Bitişi',
      dataIndex: 'endAt',
      width: 170,
      render: (endAt: string | null, row) => endAt
        ? dateTime(endAt)
        : row.ongoing ? <Typography.Text type="secondary">Sürüyor</Typography.Text> : EMPTY,
    },
    {
      title: 'Süre',
      dataIndex: 'durationMs',
      width: 130,
      render: (ms: number | null) => (ms === null ? EMPTY : formatDuration(ms)),
    },
    {
      title: 'Ekip',
      dataIndex: 'teamId',
      width: 160,
      ellipsis: true,
      render: (teamId: number | null) => (teamId ? teamNames.get(teamId) ?? `#${teamId}` : EMPTY),
    },
    { title: 'Değiştiren', dataIndex: 'changedByUsername', width: 140, ellipsis: true },
    {
      title: 'Gerekçe',
      dataIndex: 'reason',
      ellipsis: { showTitle: false },
      render: (reason: string | null) => reason
        ? <Typography.Text ellipsis={{ tooltip: reason }}>{reason}</Typography.Text>
        : EMPTY,
    },
  ];

  return (
    <Table<StatusMovement>
      className="data-grid"
      rowKey="id"
      size="middle"
      loading={loading}
      columns={columns}
      dataSource={rows}
      pagination={false}
      scroll={{ x: 1300 }}
      locale={{ emptyText: 'Geçmiş kaydı yok' }}
    />
  );
}
