import { PlusOutlined } from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, DatePicker, Flex, Select, message } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { LEAVE_STATUSES, type LeaveStatus } from '../api/leaves.api';
import { useAuth } from '../auth/AuthContext';
import LeaveCreateModal from '../components/LeaveCreateModal';
import LeaveDetailDrawer from '../components/LeaveDetailDrawer';
import LeaveTable from '../components/LeaveTable';
import PageHeader from '../components/PageHeader';
import WorkforceUserSelect from '../components/WorkforceUserSelect';

function positiveInt(value: string | null | undefined) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= 2147483647 ? number : undefined;
}

function calendarDate(value: string | null) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && dayjs(value).format('YYYY-MM-DD') === value ? value : undefined;
}

export default function LeavesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { canManage, canPlan } = useAuth();
  const [creating, setCreating] = useState(false);

  const selectedId = positiveInt(id);
  const state = params.get('status');
  const status = state && Object.hasOwn(LEAVE_STATUSES, state) ? state as LeaveStatus : undefined;
  const from = calendarDate(params.get('from'));
  const to = calendarDate(params.get('to'));
  const validRange = !from || !to || from <= to;
  const filters = {
    status, workforceUserId: positiveInt(params.get('workforceUserId')),
    from: validRange ? from : undefined, to: validRange ? to : undefined,
    page: positiveInt(params.get('page')) ?? 1, limit: 20,
  };
  const range: [Dayjs | null, Dayjs | null] | null = filters.from || filters.to
    ? [filters.from ? dayjs(filters.from) : null, filters.to ? dayjs(filters.to) : null] : null;
  const search = params.toString();
  const suffix = search ? `?${search}` : '';

  function updateFilters(values: Record<string, string | number | undefined>) {
    const next = new URLSearchParams(params);
    next.delete('page');
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setParams(next);
  }

  function onCreated(leaveId: number) {
    setCreating(false);
    message.success('İzin talebi oluşturuldu');
    void queryClient.invalidateQueries({ queryKey: ['leaves'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    navigate(`/leaves/${leaveId}${suffix}`);
  }

  return (
    <>
      <PageHeader title="İzinler" extra={canPlan && (
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>Yeni izin talebi</Button>
      )} />
      <Card className="page-card">
        <Flex vertical gap={16}>
          <Flex wrap align="center" gap={12}>
            <Select<LeaveStatus> aria-label="Duruma göre filtrele" placeholder="Tüm durumlar" allowClear
              style={{ width: 175 }} value={filters.status}
              options={Object.entries(LEAVE_STATUSES).map(([value, label]) => ({ value: value as LeaveStatus, label }))}
              onChange={(value) => updateFilters({ status: value })} />
            <WorkforceUserSelect aria-label="Personele göre filtrele" style={{ width: 230 }}
              value={filters.workforceUserId} onChange={(value) => updateFilters({ workforceUserId: value })} />
            <DatePicker.RangePicker placeholder={['Başlangıç tarihi', 'Bitiş tarihi']} aria-label="Tarih aralığına göre filtrele" format="DD.MM.YYYY" value={range}
              onChange={(dates) => updateFilters({ from: dates?.[0]?.format('YYYY-MM-DD'), to: dates?.[1]?.format('YYYY-MM-DD') })} />
            {(status || filters.workforceUserId || range) && <Button onClick={() => setParams({})}>Filtreleri temizle</Button>}
          </Flex>
          <LeaveTable filters={filters} detailSearch={suffix}
            onPageChange={(page) => updateFilters({ page: page === 1 ? undefined : page })} />
        </Flex>
      </Card>
      {canPlan && creating && <LeaveCreateModal onClose={() => setCreating(false)} onCreated={onCreated} />}
      {selectedId && <LeaveDetailDrawer key={selectedId} id={selectedId} canPlan={canPlan} isAdmin={canManage}
        onClose={() => navigate(`/leaves${suffix}`, { replace: true })} />}
      {id && !selectedId && <Alert style={{ marginTop: 16 }} type="error" showIcon message="Geçersiz izin talebi numarası" />}
    </>
  );
}
