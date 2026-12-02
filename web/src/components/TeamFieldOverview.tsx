import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Flex, List, Row, Spin, Typography } from 'antd';
import dayjs from 'dayjs';
import { Link } from 'react-router';
import { listShifts } from '../api/shifts.api';
import { getTeam } from '../api/teams.api';
import { listWorkOrders } from '../api/work-orders.api';
import { ISTANBUL_TIME_ZONE, toIso } from '../utils/date';
import { ACTIVE_WORK_ORDER_STATUSES } from '../utils/work-order';
import { StatusBadge } from './WorkOrderTags';

type Props = {
  teamId: number;
  today: string;
  onShowOpenOrders?: () => void;
  context?: 'assignment';
};

export default function TeamFieldOverview({ teamId, today, onShowOpenOrders, context }: Props) {
  const schedulingAssignment = context === 'assignment';
  const orderLabel = schedulingAssignment ? 'Atanmış ve devam eden işler' : 'Açık işler';
  const tomorrow = dayjs.utc(today).add(1, 'day').format('YYYY-MM-DD');
  const shiftParams = {
    teamId,
    from: toIso(dayjs.tz(today, ISTANBUL_TIME_ZONE)),
    to: toIso(dayjs.tz(tomorrow, ISTANBUL_TIME_ZONE)),
  };
  const workOrderParams = {
    teamId,
    status: schedulingAssignment ? ACTIVE_WORK_ORDER_STATUSES.filter((status) => status !== 'OPEN') : ACTIVE_WORK_ORDER_STATUSES,
    sortBy: 'dueAt',
    sortOrder: 'asc',
    limit: 5,
  } as const;
  const team = useQuery({
    queryKey: ['teams', 'detail', String(teamId)],
    queryFn: () => getTeam(teamId),
  });
  const workOrders = useQuery({
    queryKey: ['work-orders', 'team-field', workOrderParams],
    queryFn: () => listWorkOrders(workOrderParams),
  });
  const shifts = useQuery({
    queryKey: ['shifts', shiftParams],
    queryFn: () => listShifts(shiftParams),
  });

  return (
    <Card
      className="page-card dash-card"
      title={team.data
        ? `${team.data.name} · ${schedulingAssignment ? 'İş yükü ve vardiyalar' : 'Saha görünümü'}`
        : 'Ekip iş yükü ve vardiyalar'}
      style={{ marginBottom: 16 }}
    >
      <Row gutter={[20, 16]}>
        <Col xs={24} lg={12}>
          <Flex justify="space-between" align="center" wrap gap={8}>
            <Typography.Text strong>
              {orderLabel}{workOrders.data ? ` (${workOrders.data.total})` : ''}
            </Typography.Text>
            {onShowOpenOrders && Boolean(workOrders.data?.total) && (
              <Button size="small" onClick={onShowOpenOrders}>Açık işleri filtrele</Button>
            )}
          </Flex>
          {workOrders.isError ? <Alert type="error" message={`${orderLabel} yüklenemedi.`} /> : (
            <Spin spinning={workOrders.isPending}>
              <List
                size="small"
                dataSource={workOrders.data?.data ?? []}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={schedulingAssignment ? 'Atanmış veya devam eden iş yok' : 'Açık iş emri yok'} /> }}
                renderItem={(order) => (
                  <List.Item>
                    <Flex wrap align="center" gap={8}>
                      {schedulingAssignment
                        ? <span>{order.code} · {order.title}</span>
                        : <Link to={`/work-orders/${order.id}`}>{order.code} · {order.title}</Link>}
                      <StatusBadge status={order.status} />
                    </Flex>
                  </List.Item>
                )}
              />
            </Spin>
          )}
        </Col>
        <Col xs={24} lg={12}>
          <Typography.Text strong>Bugünkü vardiyalar{shifts.data ? ` (${shifts.data.length})` : ''}</Typography.Text>
          {shifts.isError ? <Alert type="error" message="Bugünkü vardiyalar yüklenemedi." /> : (
            <Spin spinning={shifts.isPending}>
              <List
                size="small"
                dataSource={shifts.data ?? []}
                pagination={shifts.data && shifts.data.length > 5 ? { pageSize: 5, size: 'small' } : false}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Bugün vardiya yok" /> }}
                renderItem={(shift) => (
                  <List.Item>
                    <Flex wrap align="center" gap={8}>
                      {schedulingAssignment ? (
                        <span>{shift.workforceUser.firstname} {shift.workforceUser.lastname}</span>
                      ) : (
                        <Link to={`/workforce-users/${shift.workforceUserId}`}>
                          {shift.workforceUser.firstname} {shift.workforceUser.lastname}
                        </Link>
                      )}
                      <Typography.Text type="secondary">
                        {dayjs(shift.startAt).tz(ISTANBUL_TIME_ZONE).format('DD.MM HH:mm')}
                        {' – '}
                        {dayjs(shift.endAt).tz(ISTANBUL_TIME_ZONE).format('DD.MM HH:mm')}
                      </Typography.Text>
                    </Flex>
                  </List.Item>
                )}
              />
            </Spin>
          )}
        </Col>
      </Row>
    </Card>
  );
}
