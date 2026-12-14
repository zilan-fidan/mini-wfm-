import {
  CalendarOutlined, CheckCircleOutlined, ClockCircleOutlined, FileTextOutlined,
  HourglassOutlined, TeamOutlined,
} from '@ant-design/icons';
import { Alert, Card, Col, Empty, Flex, Row, Typography } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/tr';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useDashboardSummary } from '../../hooks/useDashboardSummary';
import { ISTANBUL_TIME_ZONE } from '../../utils/date';
import { ACTIVE_WORK_ORDER_STATUSES } from '../../utils/work-order';
import KpiCard from './KpiCard';
import TeamWorkOrderChart from './TeamWorkOrderChart';
import WeeklyBarChart from './WeeklyBarChart';

const weekdays = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const openFilters = new URLSearchParams(ACTIVE_WORK_ORDER_STATUSES.map((status) => ['status', status]));

function LastUpdate({ generatedAt }: { generatedAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const generated = dayjs(generatedAt).tz(ISTANBUL_TIME_ZONE);
  const minutes = Math.max(0, Math.floor((now - generated.valueOf()) / 60_000));
  return (
    <Typography.Text type="secondary">
      Son güncelleme: <time dateTime={generatedAt}>{generated.format('HH:mm')}</time>{' '}
      ({minutes === 0 ? 'az önce' : `${minutes} dk önce`})
    </Typography.Text>
  );
}

export default function DashboardOverview() {
  const { data, isLoading, isError } = useDashboardSummary();
  const date = dayjs(data?.generatedAt).tz(ISTANBUL_TIME_ZONE).format('YYYY-MM-DD');
  const weekly = data?.last7Days.map(({ date, opened, completed }) => {
    const day = dayjs(date).locale('tr');
    return {
      label: `${weekdays[day.day()]} ${day.format('D MMM')}`,
      fullLabel: day.format('D MMMM dddd'),
      a: opened,
      b: completed,
    };
  }) ?? [];

  const cards = [
    { title: 'Açık İş Emri', icon: <FileTextOutlined />, value: data?.openWorkOrders, to: `/work-orders?${openFilters}` },
    { title: 'Geciken', icon: <ClockCircleOutlined />, value: data?.overdueWorkOrders, to: '/work-orders?overdue=true', tone: 'danger' as const },
    { title: 'Bugün Tamamlanan', icon: <CheckCircleOutlined />, value: data?.completedToday, to: `/work-orders?completedOn=${date}` },
    {
      title: 'Bugün Vardiyada',
      icon: <TeamOutlined />,
      value: data && `${data.staffOnShiftToday.onShift} / ${data.staffOnShiftToday.activeTotal}`,
      to: `/shifts?date=${date}`,
    },
    { title: 'Bekleyen İzin', icon: <HourglassOutlined />, value: data?.pendingLeaves, to: '/leaves?status=PENDING' },
    { title: 'Bugün İzinli', icon: <CalendarOutlined />, value: data?.onLeaveToday, to: `/leaves?status=APPROVED&from=${date}&to=${date}` },
  ];

  return (
    <Flex vertical gap={16} style={{ marginBottom: 16 }}>
      {isError && <Alert type="warning" showIcon message="Ana sayfa özeti güncellenemedi." />}
      {data && <LastUpdate generatedAt={data.generatedAt} />}
      <Row gutter={[16, 16]} aria-busy={isLoading}>
        {cards.map(({ title, icon, value, tone, to }) => {
          const card = <KpiCard icon={icon} title={title} value={value ?? '—'} tone={tone} loading={isLoading} />;
          return (
            <Col key={title} xs={24} sm={12} xl={8}>
              {to && data ? <Link className="kpi-link" to={to}>{card}</Link> : card}
            </Col>
          );
        })}
      </Row>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={13}>
          <Card className="page-card dash-card" title="Son 7 Gün" loading={isLoading} style={{ height: '100%' }}>
            {weekly.some(({ a, b }) => a > 0 || b > 0)
              ? <WeeklyBarChart data={weekly} seriesA="Açılan" seriesB="Tamamlanan" />
              : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Son 7 günde açılan veya tamamlanan iş emri yok" />}
          </Card>
        </Col>
        <Col xs={24} xl={11}>
          <Card className="page-card dash-card" title="Ekip Bazında İş Emirleri" loading={isLoading} style={{ height: '100%' }}>
            {data?.byTeam.some((team) => team.openWorkOrders > 0 || team.overdueWorkOrders > 0)
              ? <TeamWorkOrderChart teams={data.byTeam} />
              : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Aktif ekiplerde açık iş emri yok" />}
          </Card>
        </Col>
      </Row>
    </Flex>
  );
}
