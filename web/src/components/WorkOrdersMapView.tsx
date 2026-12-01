import { useQuery } from '@tanstack/react-query';
import { Alert, Empty, Flex, Spin, Typography } from 'antd';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { CircleMarker, Popup } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import { listWorkOrders } from '../api/work-orders.api';
import type { ListWorkOrdersParams } from '../types/work-order';
import { OverdueBadge, PriorityBadge, StatusBadge } from './WorkOrderTags';
import WorkOrderMap from './WorkOrderMap';

type Props = { filters: Omit<ListWorkOrdersParams, 'page' | 'limit'> };

export default function WorkOrdersMapView({ filters }: Props) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['work-orders', 'map', filters],
    queryFn: async ({ signal }) => {
      const params = { ...filters, hasLocation: true, limit: 100 };
      const first = await listWorkOrders({ ...params, page: 1 }, signal);
      const orders = new Map(first.data.map((order) => [order.id, order]));
      const pageCount = Math.ceil(first.total / first.limit);

      for (let page = 2; page <= pageCount; page++) {
        const result = await listWorkOrders({ ...params, page }, signal);
        for (const order of result.data) orders.set(order.id, order);
      }

      return [...orders.values()];
    },
  });

  const markers = useMemo(() => (data ?? []).flatMap((order) => {
    if (order.latitude == null || order.longitude == null) return [];
    const point: LatLngTuple = [order.latitude, order.longitude];
    return [{ order, point }];
  }), [data]);
  const points = useMemo(() => markers.map(({ point }) => point), [markers]);

  if (isPending) return <Flex justify="center"><Spin aria-label="Harita yükleniyor" /></Flex>;
  if (!data && isError) return <Alert type="error" message="Harita için iş emirleri yüklenemedi." />;
  if (!markers.length) return <Empty description="Bu filtrelere uyan konumlu iş emri bulunamadı." />;

  return (
    <Flex vertical gap={8}>
      <Typography.Text type="secondary">{markers.length} konumlu iş emri</Typography.Text>
      <WorkOrderMap points={points}>
        {markers.map(({ order, point }) => (
          <CircleMarker
            key={order.id}
            center={point}
            radius={8}
            color={order.isOverdue ? '#b42318' : '#155eef'}
            fillOpacity={0.85}
          >
            <Popup>
              <Flex vertical gap={6}>
                <Link to={`/work-orders/${order.id}`}>{order.code} · {order.title}</Link>
                <span>{order.team?.name ?? 'Ekibe atanmadı'}</span>
                <Flex wrap gap={4}>
                  <StatusBadge status={order.status} />
                  <PriorityBadge priority={order.priority} />
                  {order.isOverdue && <OverdueBadge />}
                </Flex>
              </Flex>
            </Popup>
          </CircleMarker>
        ))}
      </WorkOrderMap>
    </Flex>
  );
}
