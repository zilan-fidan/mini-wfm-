import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, Spin, Typography } from 'antd';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { LatLngTuple } from 'leaflet';
import { listWorkOrders } from '../api/work-orders.api';
import type { ListWorkOrdersParams, WorkOrderLocation } from '../types/work-order';
import { OverdueBadge, PriorityBadge, StatusBadge } from './WorkOrderTags';
import WorkOrderMap, { type MapViewport } from './WorkOrderMap';
import WorkOrderMarkerClusters from './WorkOrderMarkerClusters';

type MapFilters = Omit<ListWorkOrdersParams, 'page' | 'limit'>;

export type WorkOrdersMapReturn = {
  filters: MapFilters;
  selectedId: number;
  groupIds?: number[];
  viewport?: MapViewport;
};

type Props = {
  filters: MapFilters;
  restored?: WorkOrdersMapReturn;
  onOpenDetail: (snapshot: WorkOrdersMapReturn) => void;
  onCreateAt?: (location: WorkOrderLocation) => void;
};

export default function WorkOrdersMapView({ filters, restored, onOpenDetail, onCreateAt }: Props) {
  const filterKey = JSON.stringify(filters);
  const [lastFilterKey, setLastFilterKey] = useState(filterKey);
  const [pickingLocation, setPickingLocation] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(restored?.selectedId ?? null);
  const [openGroup, setOpenGroup] = useState(() => restored?.groupIds ? new Set(restored.groupIds) : null);
  const [restoredViewport, setRestoredViewport] = useState(restored?.viewport);
  if (lastFilterKey !== filterKey) {
    setLastFilterKey(filterKey);
    setOpenGroup(null);
    setRestoredViewport(undefined);
    setSelectedId(null);
  }
  const viewport = useRef<MapViewport>(undefined);
  const trackViewport = useCallback((value: MapViewport) => { viewport.current = value; }, []);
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

  const groupIds = openGroup && (!data || data.some((order) =>
    openGroup.has(order.id) && order.latitude != null && order.longitude != null))
    ? openGroup
    : undefined;
  const showGroup = useCallback((ids: number[]) => {
    setOpenGroup(new Set(ids));
    setRestoredViewport(undefined);
    setSelectedId(null);
  }, []);

  const markers = useMemo(() => (data ?? []).flatMap((order) => {
    if ((groupIds && !groupIds.has(order.id)) || order.latitude == null || order.longitude == null) return [];
    const point: LatLngTuple = [order.latitude, order.longitude];
    return [{ order, point }];
  }), [data, groupIds]);
  const points = useMemo(() => markers.map(({ point }) => point), [markers]);

  const isLoading = isPending || isPlaceholderData;
  const selectedOrder = isLoading ? undefined : markers.find(({ order }) => order.id === selectedId)?.order;

  return (
    <Flex vertical gap={8}>
      <Flex wrap align="center" justify="space-between" gap={8}>
        <Typography.Text type="secondary" role="status">
          {isLoading ? 'İş emirleri yükleniyor…' : groupIds
            ? `Grupta ${markers.length} iş emri`
            : `${markers.length} konumlu iş emri`}
        </Typography.Text>
        <Flex wrap gap={8}>
          {!isLoading && groupIds && (
            <Button size="small" onClick={() => { setOpenGroup(null); setRestoredViewport(undefined); setSelectedId(null); }}>
              Tüm işaretçileri göster
            </Button>
          )}
          {onCreateAt && (
            <Button size="small" onClick={() => setPickingLocation(!pickingLocation)} aria-pressed={pickingLocation}>
              {pickingLocation ? 'Konum seçimini iptal et' : 'Haritadan iş emri oluştur'}
            </Button>
          )}
        </Flex>
      </Flex>
      {pickingLocation && <Typography.Text>Yeni iş emri için haritada bir konum seçin.</Typography.Text>}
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
              <Link
                to={`/work-orders/${selectedOrder.id}`}
                state={{ fromWorkOrdersMap: true }}
                onClick={() => onOpenDetail({
                  filters,
                  selectedId: selectedOrder.id,
                  groupIds: groupIds && [...groupIds],
                  viewport: viewport.current,
                })}
              >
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
        <Flex wrap align="center" gap="6px 16px" role="group" aria-label="Harita işaretçileri">
          <Typography.Text className="work-order-map-legend-item" type="secondary">
            <span className="work-order-pin" aria-hidden="true" />
            Gecikmeyen iş
          </Typography.Text>
          <Typography.Text className="work-order-map-legend-item" type="secondary">
            <span className="work-order-pin work-order-pin--overdue" aria-hidden="true" />
            Geciken iş
          </Typography.Text>
          <Typography.Text className="work-order-map-legend-item" type="secondary">
            <span className="work-order-pin-cluster" aria-hidden="true">3</span>
            Yakın işlerin grubu
          </Typography.Text>
        </Flex>
        <WorkOrderMap
          points={points}
          maxFitZoom={groupIds ? 19 : undefined}
          initialViewport={groupIds || !openGroup ? restoredViewport : undefined}
          onViewportChange={trackViewport}
          onSelect={pickingLocation && onCreateAt ? (location) => {
            setPickingLocation(false);
            onCreateAt(location);
          } : undefined}
        >
          {!isLoading && (
            <WorkOrderMarkerClusters
              markers={markers}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onOpenGroup={showGroup}
              groupOpen={Boolean(groupIds)}
            />
          )}
        </WorkOrderMap>
      </div>
    </Flex>
  );
}
