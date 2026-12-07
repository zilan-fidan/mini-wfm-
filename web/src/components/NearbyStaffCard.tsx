import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Table, Typography } from 'antd';
import { getNearbyStaff, type NearbyStaff } from '../api/staff-locations.api';

const kilometers = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const columns = [
  { title: 'Ad soyad', key: 'name', render: (_: unknown, { firstname, lastname }: NearbyStaff) => `${firstname} ${lastname}` },
  { title: 'Ekip', key: 'team', render: (_: unknown, { team }: NearbyStaff) => team?.name ?? 'Ekipsiz' },
  { title: 'Mesafe', key: 'distance', render: (_: unknown, { distanceM }: NearbyStaff) => `${kilometers.format(distanceM / 1000)} km` },
];

export default function NearbyStaffCard({ workOrderId, hasLocation }: { workOrderId: number; hasLocation: boolean }) {
  const query = useQuery({
    queryKey: ['work-orders', 'nearby-staff', workOrderId],
    queryFn: ({ signal }) => getNearbyStaff(workOrderId, signal),
    enabled: hasLocation,
  });

  return (
    <Card className="page-card" title="Yakındaki personel">
      {!hasLocation ? (
        <Typography.Text type="secondary">Yakındaki personeli görmek için iş emrine konum ekleyin.</Typography.Text>
      ) : query.isError ? (
        <Alert
          type="warning"
          showIcon
          message="Yakındaki personel yüklenemedi."
          action={<Button size="small" onClick={() => void query.refetch()}>Tekrar dene</Button>}
        />
      ) : (
        <Table
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={query.data}
          loading={query.isPending}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="5 km içinde çevrimiçi personel yok." /> }}
        />
      )}
    </Card>
  );
}
