import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Flex, theme, Typography } from 'antd';
import { isAxiosError } from 'axios';
import type { LatLngTuple } from 'leaflet';
import { useMap } from 'react-leaflet';
import { Link } from 'react-router';
import WorkOrderMap, { type MapViewport } from '../components/WorkOrderMap';
import WorkOrderMarkerClusters from '../components/WorkOrderMarkerClusters';
import { OverdueBadge, PriorityBadge, StatusBadge } from '../components/WorkOrderTags';
import { useWorkOrdersMap } from '../hooks/useWorkOrdersMap';
import './MapPage.css';

const ISTANBUL: MapViewport = { center: [41.0082, 28.9784], zoom: 12 };
const EMPTY_POINTS: LatLngTuple[] = [];
const ZOOM_WARNING = 'Bu alanda çok fazla iş emri var, yakınlaştırın';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

type VisibleArea = { bbox: string | null };

function TrackVisibleArea({ onChange }: { onChange: (area: VisibleArea) => void }) {
  const map = useMap();

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => clearTimeout(timeout);
    const schedule = () => {
      cancel();
      timeout = setTimeout(() => {
        const bounds = map.getBounds();
        const center = map.getCenter();
        const worldOffset = 360 * Math.round((center.lng - center.wrap().lng) / 360);
        const west = Math.max(-180, bounds.getWest() - worldOffset);
        const east = Math.min(180, bounds.getEast() - worldOffset);
        // Kutuyu dışa yuvarlayarak görünür kenardaki işaretçileri sorguya dahil et.
        const minLng = Math.floor(west * 1000);
        const minLat = Math.floor(bounds.getSouth() * 1000);
        const maxLng = Math.ceil(east * 1000);
        const maxLat = Math.ceil(bounds.getNorth() * 1000);
        const fits = maxLng - minLng <= 1000 && maxLat - minLat <= 1000;
        const bbox = fits
          ? [minLng, minLat, maxLng, maxLat].map((value) => (value / 1000).toFixed(3)).join(',')
          : null;
        onChange({ bbox });
      }, 300);
    };

    map.on('movestart zoomstart', cancel);
    map.on('moveend', schedule);
    schedule();
    return () => {
      cancel();
      map.off('movestart zoomstart', cancel);
      map.off('moveend', schedule);
    };
  }, [map, onChange]);

  return null;
}

export default function MapPage() {
  const [area, setArea] = useState<VisibleArea>();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { token } = theme.useToken();
  const { data, error, isFetching, refetch } = useWorkOrdersMap(area?.bbox ?? null);
  const markers = useMemo(() => (data?.items ?? []).map((order) => ({
    order,
    point: [order.location.lat, order.location.lng] satisfies LatLngTuple,
  })), [data]);
  const selected = data?.items.find(({ id }) => id === selectedId);
  const zoomRejected = isAxiosError(error) && error.response?.status === 400
    && error.response.data?.message === 'Haritayı yakınlaştırın';
  const showZoomWarning = area?.bbox === null || data?.truncated || zoomRejected;

  return (
    <section className="map-page" aria-label="İş emri haritası">
      <WorkOrderMap points={EMPTY_POINTS} initialViewport={ISTANBUL} size="full" tileUrl={TILE_URL} attribution={ATTRIBUTION}>
        <TrackVisibleArea onChange={setArea} />
        <WorkOrderMarkerClusters markers={markers} selectedId={selectedId} onSelect={setSelectedId} />
      </WorkOrderMap>
      <div className="map-page__messages">
        {showZoomWarning ? (
          <Alert type="warning" showIcon message={ZOOM_WARNING} />
        ) : error ? (
          <Alert
            type="error"
            showIcon
            message="Harita için iş emirleri yüklenemedi."
            action={<Button size="small" onClick={() => void refetch()}>Tekrar dene</Button>}
          />
        ) : isFetching ? (
          <Alert type="info" message="İş emirleri yükleniyor…" />
        ) : null}
        {selected && (
          <div className="map-page__selection" style={{ background: token.colorBgElevated }}>
            <Flex vertical gap={8}>
              <Flex align="center" justify="space-between" gap={8}>
                <Link to={`/work-orders/${selected.id}`}>{selected.code}</Link>
                <Button size="small" type="text" onClick={() => setSelectedId(null)}>Kapat</Button>
              </Flex>
              <Typography.Text strong>{selected.title}</Typography.Text>
              <Flex wrap gap={4}>
                <StatusBadge status={selected.status} />
                <PriorityBadge priority={selected.priority} />
                {selected.isOverdue && <OverdueBadge />}
              </Flex>
            </Flex>
          </div>
        )}
      </div>
    </section>
  );
}
