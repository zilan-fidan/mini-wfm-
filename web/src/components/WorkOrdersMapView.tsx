import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Card, Flex, Spin, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CircleMarker } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import { listWorkOrders } from '../api/work-orders.api';
import type { ListWorkOrdersParams } from '../types/work-order';
import { OverdueBadge, PriorityBadge, StatusBadge } from './WorkOrderTags';
import WorkOrderMap from './WorkOrderMap';

type Props = { filters: Omit<ListWorkOrdersParams, 'page' | 'limit'> };

export default function WorkOrdersMapView({ filters }: Props) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { data, isPending, isPlaceholderData, isError } = useQuery({
    queryKey: ['work-orders', 'map', filters],
    placeholderData: keepPreviousData,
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

  const isLoading = isPending || isPlaceholderData;
  const selectedOrder = isLoading ? undefined : markers.find(({ order }) => order.id === selectedId)?.order;

  return (
    <Flex vertical gap={8}>
      <Typography.Text type="secondary" role="status">
        {isLoading ? 'İş emirleri yükleniyor…' : `${markers.length} konumlu iş emri`}
      </Typography.Text>
      <div className="work-orders-map-view">
        <Card size="small" title="İş emri bilgileri" aria-live="polite">
          {isLoading ? (
            <Spin size="small" aria-label="İş emirleri yükleniyor" />
          ) : !data && isError ? (
            <Alert type="error" message="Harita için iş emirleri yüklenemedi." />
          ) : !markers.length ? (
            <Typography.Text type="secondary">Bu filtrelere uyan konumlu iş emri bulunamadı.</Typography.Text>
          ) : selectedOrder ? (
            <Flex wrap align="center" gap={8}>
              <Link to={`/work-orders/${selectedOrder.id}`}>
                {selectedOrder.code} · {selectedOrder.title}
              </Link>
              <span>{selectedOrder.team?.name ?? 'Ekibe atanmadı'}</span>
              <Flex wrap gap={4}>
                <StatusBadge status={selectedOrder.status} />
                <PriorityBadge priority={selectedOrder.priority} />
                {selectedOrder.isOverdue && <OverdueBadge />}
              </Flex>
            </Flex>
          ) : (
            <Typography.Text type="secondary">Bilgileri görmek için haritada bir işaretçiye tıklayın.</Typography.Text>
          )}
        </Card>
        <WorkOrderMap points={points}>
          {!isLoading && markers.map(({ order, point }) => (
            <CircleMarker
              key={order.id}
              center={point}
              radius={order.id === selectedId ? 11 : 8}
              color={order.isOverdue ? '#b42318' : '#155eef'}
              fillOpacity={0.85}
              eventHandlers={{ click: () => setSelectedId(order.id) }}
            />
          ))}
        </WorkOrderMap>
      </div>
    </Flex>
  );
}
