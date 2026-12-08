import { CheckCircleOutlined, ClockCircleOutlined, FileTextOutlined, TeamOutlined } from '@ant-design/icons';
import { Alert, Card, Col, Empty, Flex, Row, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { Link } from 'react-router';
import { useDashboardSummary } from '../../hooks/useDashboardSummary';
import { formatDateTime } from '../../utils/date';
import KpiCard from './KpiCard';
import WeeklyBarChart from './WeeklyBarChart';

export default function DashboardOverview() {
  const { data, isLoading, isError } = useDashboardSummary();
  const weekly = data?.last7Days.map(({ date, opened, completed }) => ({
    label: dayjs(date).format('ddd'),
    fullLabel: dayjs(date).format('D MMMM dddd'),
    a: opened,
    b: completed,
  })) ?? [];

  return (
    <Flex vertical gap={16} style={{ marginBottom: 16 }}>
      {isError && <Alert type="warning" showIcon message="Ana sayfa özeti güncellenemedi." />}
      {data && (
        <Typography.Text type="secondary">Özet zamanı {formatDateTime(data.generatedAt)}</Typography.Text>
      )}
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} xl={6}>
          <KpiCard icon={<FileTextOutlined />} title="Açık İş Emri" value={data?.openWorkOrders ?? '—'} loading={isLoading} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <KpiCard icon={<ClockCircleOutlined />} title="Geciken İş Emri" tone="danger" value={data?.overdueWorkOrders ?? '—'} loading={isLoading} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <KpiCard icon={<CheckCircleOutlined />} title="Bugün Tamamlanan" value={data?.completedToday ?? '—'} loading={isLoading} />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <KpiCard
            icon={<TeamOutlined />}
            title="Bugün Vardiyası Olan"
            value={data?.staffOnShiftToday.onShift ?? '—'}
            badge={data && `${data.staffOnShiftToday.activeTotal} aktif personel`}
            loading={isLoading}
          />
        </Col>
      </Row>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card className="page-card dash-card" title="Aktif Ekipler" loading={isLoading} style={{ height: '100%' }}>
            {data?.byTeam.length ? (
              <div className="team-status">
                {data.byTeam.map((team) => (
                  <div className="team-status__row" key={team.teamId}>
                    <div className="team-status__icon"><TeamOutlined /></div>
                    <div className="team-status__main">
                      <div className="team-status__head">
                        <Link to={`/teams/${team.teamId}`} className="team-status__name">{team.teamName}</Link>
                        <Space wrap>
                          <Typography.Text>{team.openWorkOrders} açık</Typography.Text>
                          <Typography.Text type={team.overdueWorkOrders > 0 ? 'danger' : 'secondary'}>
                            {team.overdueWorkOrders} geciken
                          </Typography.Text>
                        </Space>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : data && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Aktif ekip yok" />}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card className="page-card dash-card" title="Son 7 Gün" loading={isLoading} style={{ height: '100%' }}>
            {data && <WeeklyBarChart data={weekly} seriesA="Oluşturulan" seriesB="Tamamlanan" />}
          </Card>
        </Col>
      </Row>
    </Flex>
  );
}
