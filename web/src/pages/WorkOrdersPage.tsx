import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Card, Checkbox, Flex, Input, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType, SorterResult } from 'antd/es/table/interface';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listWorkOrders } from '../api/work-orders.api';
import { useAuth } from '../auth/AuthContext';
import PageHeader from '../components/PageHeader';
import TeamSelect from '../components/TeamSelect';
import TeamFieldOverview from '../components/TeamFieldOverview';
import WorkOrderFormModal from '../components/WorkOrderFormModal';
import { OverdueBadge, PriorityBadge, StatusBadge } from '../components/WorkOrderTags';
import type { ListWorkOrdersParams, WorkOrder, WorkOrderPriority, WorkOrderStatus } from '../types/work-order';
import { formatDateTime, ISTANBUL_TIME_ZONE } from '../utils/date';
import { ACTIVE_WORK_ORDER_STATUSES, PRIORITY_OPTIONS, STATUS_OPTIONS } from '../utils/work-order';

type SortBy = NonNullable<ListWorkOrdersParams['sortBy']>;

export default function WorkOrdersPage() {
  const { canPlan } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [urlParams, setUrlParams] = useSearchParams();
  const urlSearch = urlParams.get('search') ?? '';
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [search, setSearch] = useState(urlSearch);

  // URL'deki arama değiştiğinde kutuyu güncelle.
  const [lastUrlSearch, setLastUrlSearch] = useState(urlSearch);
  if (urlSearch !== lastUrlSearch) {
    setLastUrlSearch(urlSearch);
    setSearchInput(urlSearch);
  }
  const status = STATUS_OPTIONS
    .map(({ value }) => value)
    .filter((value) => urlParams.getAll('status').includes(value));
  const date = urlParams.get('completedOn');
  const completedOn = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date
    ? date
    : undefined;
  const overdue = urlParams.get('overdue') === 'true';

  function setFilter(name: string, values: string[]) {
    setPage(1);
    setUrlParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete(name);
      values.forEach((value) => next.append(name, value));
      return next;
    });
  }

  const setStatus = (values: WorkOrderStatus[]) => setFilter('status', values);
  const setOverdue = (checked: boolean) => setFilter('overdue', checked ? ['true'] : []);
  const [priorities, setPriorities] = useState<WorkOrderPriority[]>([]);
  const [teamIds, setTeamIds] = useState<number[]>([]);
  const selectedTeamId = teamIds.length === 1 ? teamIds[0] : undefined;
  const [sort, setSort] = useState<{ sortBy: SortBy; sortOrder: 'asc' | 'desc' }>({ sortBy: 'createdAt', sortOrder: 'desc' });
  const [todayOnly, setTodayOnly] = useState(false);
  const [newOrder, setNewOrder] = useState(false);
  const today = dayjs().tz(ISTANBUL_TIME_ZONE).format('YYYY-MM-DD');

  useEffect(() => {
    const nextSearch = searchInput.trim();
    if (nextSearch === search) return;

    const timer = setTimeout(() => {
      setSearch(nextSearch);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchInput, search]);

  const filters = {
    search: search || undefined,
    status: status.length ? status : undefined,
    priority: priorities.length ? priorities : undefined,
    teamId: teamIds.length ? teamIds : undefined,
    overdue: overdue || undefined,
    completedOn,
    dueOn: todayOnly ? today : undefined,
  };
  const params: ListWorkOrdersParams = { ...filters, ...sort, page, limit: pageSize };

  const { data, isFetching } = useQuery({
    queryKey: ['work-orders', params],
    queryFn: () => listWorkOrders(params),
    placeholderData: keepPreviousData,
  });

  // Filtre değişince ilk sayfaya dön
  const withReset =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  const sortOrderOf = (key: SortBy) =>
    sort.sortBy === key ? (sort.sortOrder === 'asc' ? 'ascend' : 'descend') : null;

  const columns: ColumnsType<WorkOrder> = [
    {
      title: 'Kod',
      dataIndex: 'code',
      width: 140,
      render: (code: string, r) => (
        <Link to={`/work-orders/${r.id}`} style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
          {code}
        </Link>
      ),
    },
    {
      title: 'Başlık',
      dataIndex: 'title',
      ellipsis: true,
      render: (title: string, r) => (
        <Flex vertical>
          <Typography.Text strong ellipsis>
            {title}
          </Typography.Text>
          {r.description && (
            <Typography.Text type="secondary" ellipsis style={{ fontSize: 12 }}>
              {r.description}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    { title: 'Durum', dataIndex: 'status', width: 130, render: (s: WorkOrderStatus) => <StatusBadge status={s} /> },
    {
      title: 'Öncelik',
      dataIndex: 'priority',
      width: 110,
      sorter: true,
      sortOrder: sortOrderOf('priority'),
      render: (p: WorkOrderPriority) => <PriorityBadge priority={p} />,
    },
    {
      title: 'Ekip',
      key: 'team',
      width: 180,
      render: (_, r) => (r.team ? <Link to={`/teams/${r.team.id}`}>{r.team.name}</Link> : <Typography.Text type="secondary">Atanmadı</Typography.Text>),
    },
    {
      title: 'Son tarih',
      dataIndex: 'dueAt',
      width: 190,
      sorter: true,
      sortOrder: sortOrderOf('dueAt'),
      render: (dueAt: string, r) => (
        <Space size={4} wrap>
          <span>{formatDateTime(dueAt)}</span>
          {r.isOverdue && <OverdueBadge />}
        </Space>
      ),
    },
    {
      title: 'Oluşturulma',
      dataIndex: 'createdAt',
      width: 145,
      sorter: true,
      sortOrder: sortOrderOf('createdAt'),
      render: (v: string) => dayjs(v).format('DD.MM.YYYY'),
    },
  ];

  return (
    <>
      <PageHeader
        title="İş Emirleri"
        extra={
          <Space wrap style={{ marginInlineStart: 'auto' }}>
            <Input
              allowClear
              prefix={<SearchOutlined style={{ color: '#8a8fa8' }} />}
              aria-label="İş emri ara"
              placeholder="Kod veya başlık ara..."
              style={{ width: 200 }}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onPressEnter={() => withReset(setSearch)(searchInput.trim())}
            />
            <Select<WorkOrderStatus[]>
              mode="multiple"
              allowClear
              placeholder="Tüm durumlar"
              maxTagCount="responsive"
              style={{ width: 190 }}
              options={STATUS_OPTIONS}
              value={status}
              onChange={setStatus}
            />
            <TeamSelect<number[]>
              aria-label="Ekip filtresi"
              mode="multiple"
              maxTagCount="responsive"
              value={teamIds}
              onChange={withReset(setTeamIds)}
              placeholder="Tüm ekipler"
              style={{ width: 170 }}
            />
            {canPlan && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setNewOrder(true)}>
                Yeni İş Emri
              </Button>
            )}
          </Space>
        }
      />

      {selectedTeamId !== undefined && (
        <TeamFieldOverview
          key={selectedTeamId}
          teamId={selectedTeamId}
          today={today}
          onShowOpenOrders={() => setStatus(ACTIVE_WORK_ORDER_STATUSES)}
        />
      )}

      <Card
        className="page-card dash-card"
        title={data ? `İş Emri Listesi (${data.total})` : 'İş Emri Listesi'}
        extra={
          <Space wrap>
            <Select<WorkOrderPriority[]>
              aria-label="Öncelik filtresi"
              mode="multiple"
              maxTagCount="responsive"
              allowClear
              placeholder="Tüm öncelikler"
              style={{ width: 150 }}
              options={PRIORITY_OPTIONS}
              value={priorities}
              onChange={withReset(setPriorities)}
            />
            {completedOn && (
              <Tag closable onClose={() => setFilter('completedOn', [])}>
                {dayjs(completedOn).format('DD.MM.YYYY')} günü tamamlananlar
              </Tag>
            )}
            <Checkbox checked={todayOnly} onChange={(e) => withReset(setTodayOnly)(e.target.checked)}>
              Son tarihi bugün
            </Checkbox>
            <Checkbox checked={overdue} onChange={(e) => setOverdue(e.target.checked)}>
              Sadece gecikenler
            </Checkbox>
          </Space>
        }
      >
        <Table<WorkOrder>
          rowKey="id"
          scroll={{ x: 1000 }}
          columns={columns}
          dataSource={data?.data}
          loading={isFetching}
          locale={{ emptyText: 'Kayıt bulunamadı' }}
          rowClassName={(r) => (r.isOverdue ? 'row-overdue' : '')}
          onChange={(_, __, sorter) => {
            const s = sorter as SorterResult<WorkOrder>;
            const field = s.column ? ((s.column as { dataIndex?: string }).dataIndex as SortBy) : 'createdAt';
            setSort({ sortBy: field, sortOrder: s.order === 'ascend' ? 'asc' : 'desc' });
          }}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            onChange: (newPage, newPageSize) => {
              if (newPageSize !== pageSize) {
                setPageSize(newPageSize);
                setPage(1);
              } else {
                setPage(newPage);
              }
            },
          }}
        />
      </Card>

      {canPlan && (
        <WorkOrderFormModal
          open={newOrder}
          workOrder={null}
          onClose={() => setNewOrder(false)}
        />
      )}
    </>
  );
}
