import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Table } from 'antd';
import { Link } from 'react-router';
import { extractErrorMessage } from '../api/http';
import { LEAVE_TYPES, listLeaves, type Leave, type LeaveFilters, type LeaveStatus } from '../api/leaves.api';
import { formatDate } from '../utils/date';
import LeaveStatusTag from './LeaveStatusTag';

type Props = {
  filters: LeaveFilters;
  detailSearch: string;
  onPageChange: (page: number) => void;
};

export default function LeaveTable({ filters, detailSearch, onPageChange }: Props) {
  const list = useQuery({ queryKey: ['leaves', 'list', filters], queryFn: () => listLeaves(filters) });

  return (
    <>
      {list.isError && <Alert type="error" showIcon message={extractErrorMessage(list.error)}
        action={<Button size="small" onClick={() => void list.refetch()}>Tekrar dene</Button>} />}
      <Table<Leave> className="data-grid" size="middle"
        rowKey="id"
        loading={list.isFetching}
        dataSource={list.data?.items}
        scroll={{ x: 900 }}
        locale={{ emptyText: list.isError ? 'İzinler yüklenemedi' : 'İzin talebi bulunamadı' }}
        pagination={{
          current: filters.page, pageSize: filters.limit, total: list.data?.total ?? 0,
          onChange: onPageChange, showSizeChanger: false,
        }}
        columns={[
          { title: 'Personel', key: 'person', render: (_, leave) => leave.workforceUser
            ? `${leave.workforceUser.firstname} ${leave.workforceUser.lastname}`
            : `Personel #${leave.workforceUserId}` },
          { title: 'İzin türü', dataIndex: 'type', render: (type: Leave['type']) => LEAVE_TYPES[type] },
          { title: 'İzin tarihleri', key: 'range', render: (_, leave) => `${formatDate(leave.startDate)} – ${formatDate(leave.endDate)}` },
          { title: 'İş günü', dataIndex: 'workdays', align: 'right', render: (days: number) => days.toLocaleString('tr-TR') },
          { title: 'Durum', dataIndex: 'status', render: (value: LeaveStatus) => <LeaveStatusTag status={value} /> },
          { title: 'Talebi giren', key: 'creator', render: (_, leave) => leave.createdBy?.username ?? `Hesap #${leave.createdById}` },
          { title: 'Detay', key: 'detail', render: (_, leave) => (
            <Link to={`/leaves/${leave.id}${detailSearch}`} aria-label={`İzin talebi #${leave.id} ayrıntıları`}>Detay</Link>
          ) },
        ]}
      />
    </>
  );
}
