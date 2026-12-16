import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Flex, Select, theme } from 'antd';
import { isAxiosError } from 'axios';
import type { LatLngTuple } from 'leaflet';
import { CircleMarker, Popup, useMap } from 'react-leaflet';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { listWarehouses, warehouseKey, warehouseTypes } from '../api/inventory.api';
import { listTeamOptions } from '../api/teams.api';
import { listZones, zonesQueryKey } from '../api/zones.api';
import LiveStaffLayer from '../components/LiveStaffLayer';
import TeamZoneLayers from '../components/TeamZoneLayers';
import WorkOrderMap, { type MapViewport } from '../components/WorkOrderMap';
import WorkOrderMarkerClusters from '../components/WorkOrderMarkerClusters';
import type { MapWorkOrder, WorkOrdersMapFilters } from '../types/work-order';
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from '../utils/work-order';
import { useLiveStaff } from '../hooks/useLiveStaff';
import { useWorkOrdersMap } from '../hooks/useWorkOrdersMap';
import './MapPage.css';

const ISTANBUL: MapViewport = { center: [41.0082, 28.9784], zoom: 12 };
const EMPTY_POINTS: LatLngTuple[] = [];
const ZOOM_WARNING = 'Bu alanda çok fazla iş emri var, yakınlaştırın';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

const EMPTY_ORDERS: MapWorkOrder[] = [];
// İptal edilmiş iş emirleri haritada gösterilmediği için filtrede de sunulmaz.
const MAP_STATUS_OPTIONS = STATUS_OPTIONS.filter(({ value }) => value !== 'CANCELLED');

function readFilters(params: URLSearchParams): WorkOrdersMapFilters {
  const statuses = params.getAll('status');
  const priority = PRIORITY_OPTIONS.find(({ value }) => value === params.get('priority'))?.value;
  const team = params.get('teamId') ?? '';
  const teamId = /^\d+$/.test(team) ? Number(team) : 0;
  return {
    status: MAP_STATUS_OPTIONS.map(({ value }) => value).filter((value) => statuses.includes(value)),
    priority,
    teamId: Number.isSafeInteger(teamId) && teamId > 0 && teamId <= 2147483647 ? teamId : undefined,
    overdue: params.get('overdue') === 'true',
  };
}

function writeFilters(params: URLSearchParams, filters: WorkOrdersMapFilters) {
  const next = new URLSearchParams(params);
  for (const key of ['status', 'priority', 'teamId', 'overdue']) next.delete(key);
  for (const { value } of MAP_STATUS_OPTIONS) {
    if (filters.status.includes(value)) next.append('status', value);
  }
  if (filters.priority) next.set('priority', filters.priority);
  if (filters.teamId) next.set('teamId', String(filters.teamId));
  if (filters.overdue) next.set('overdue', 'true');
  return next;
}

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
  const [showWarehouses, setShowWarehouses] = useState(false);
  const [showZones, setShowZones] = useState(false);
  const [showStaff, setShowStaff] = useState(false);
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const canonicalParams = writeFilters(params, filters).toString();
  const currentParams = params.toString();

  useEffect(() => {
    if (canonicalParams !== currentParams) setParams(canonicalParams, { replace: true });
  }, [canonicalParams, currentParams, setParams]);

  const updateFilters = (changes: Partial<WorkOrdersMapFilters>) => {
    const next = writeFilters(params, { ...filters, ...changes });
    if (next.toString() !== currentParams) setParams(next);
  };

  const { token } = theme.useToken();
  const teams = useQuery({
    queryKey: ['teams', 'options'],
    queryFn: ({ signal }) => listTeamOptions(signal),
    staleTime: 5 * 60 * 1000,
  });
  const warehouses = useQuery({ queryKey: warehouseKey, queryFn: listWarehouses, enabled: showWarehouses });
  const zones = useQuery({
    queryKey: zonesQueryKey,
    queryFn: ({ signal }) => listZones(signal),
    enabled: showZones,
  });
  const liveStaff = useLiveStaff(showStaff, filters.teamId);
  const { data, error, isFetching, refetch } = useWorkOrdersMap(area?.bbox ?? null, filters);
  const zoomRejected = isAxiosError(error) && error.response?.status === 400
    && error.response.data?.message === 'Haritayı yakınlaştırın';
  const showZoomWarning = area?.bbox === null || data?.truncated || zoomRejected;

  return (
    <section className="map-page" aria-label="İş emri haritası">
      <WorkOrderMap points={EMPTY_POINTS} initialViewport={ISTANBUL} size="full" tileUrl={TILE_URL} attribution={ATTRIBUTION}>
        <TrackVisibleArea onChange={setArea} />
        {showWarehouses && warehouses.data?.map(({ id, name, code, type, location }) =>
          type !== 'VEHICLE' && location && <CircleMarker key={id} center={[location.lat, location.lng]}
            radius={8} pathOptions={{ color: '#5c2db3', fillColor: '#945de8', fillOpacity: 0.9 }}>
            <Popup><Link to={`/inventory/warehouses/${id}`}>{code} · {name}</Link><br />{warehouseTypes[type]}</Popup>
          </CircleMarker>)}
        {showZones && zones.data && <TeamZoneLayers zones={zones.data} teams={teams.data} />}
        <WorkOrderMarkerClusters key={JSON.stringify(filters)} orders={data?.items ?? EMPTY_ORDERS} />
        {showStaff && liveStaff.data && (
          <LiveStaffLayer staff={liveStaff.data} now={Math.max(liveStaff.dataUpdatedAt, liveStaff.errorUpdatedAt)} />
        )}
      </WorkOrderMap>
      <div className="map-page__messages">
        <div className="map-page__filters" style={{ background: token.colorBgElevated }} role="group" aria-label="Harita filtreleri">
          <Flex wrap gap={8}>
            <Select
              mode="multiple"
              aria-label="Durum"
              placeholder="Tüm durumlar"
              allowClear
              options={MAP_STATUS_OPTIONS}
              value={filters.status}
              onChange={(status) => updateFilters({ status })}
              maxTagCount="responsive"
            />
            <Select
              aria-label="Öncelik"
              placeholder="Tüm öncelikler"
              allowClear
              options={PRIORITY_OPTIONS}
              value={filters.priority}
              onChange={(priority) => updateFilters({ priority })}
            />
            <Select
              aria-label="Ekip"
              placeholder="Tüm ekipler"
              allowClear
              showSearch              optionFilterProp="label"
              options={teams.data}
              loading={teams.isPending}
              value={filters.teamId}
              onChange={(teamId) => updateFilters({ teamId })}
            />
          </Flex>
          <Flex wrap gap={12}>
            <Checkbox checked={filters.overdue} onChange={(event) => updateFilters({ overdue: event.target.checked })}>
              Yalnızca gecikenler
            </Checkbox>
            <Checkbox checked={showWarehouses} onChange={(event) => setShowWarehouses(event.target.checked)}>
              Depolar
            </Checkbox>
            <Checkbox checked={showZones} onChange={(event) => setShowZones(event.target.checked)}>
              Bölgeler
            </Checkbox>
            <Checkbox checked={showStaff} onChange={(event) => setShowStaff(event.target.checked)}>
              Canlı personel
            </Checkbox>
          </Flex>
          {showStaff && liveStaff.isError && (
            <Alert
              type="warning"
              message="Canlı personel konumları yüklenemedi."
              action={<Button size="small" onClick={() => void liveStaff.refetch()}>Tekrar dene</Button>}
            />
          )}
          {showWarehouses && warehouses.isError && <Alert type="warning" message="Depolar yüklenemedi."
            action={<Button size="small" onClick={() => void warehouses.refetch()}>Tekrar dene</Button>} />}
          {showZones && zones.isError && (
            <Alert
              type="warning"
              message="Bölgeler yüklenemedi."
              action={<Button size="small" onClick={() => void zones.refetch()}>Tekrar dene</Button>}
            />
          )}
          {teams.isError && (
            <Alert
              type="warning"
              message="Ekipler yüklenemedi."
              action={<Button size="small" onClick={() => void teams.refetch()}>Tekrar dene</Button>}
            />
          )}
        </div>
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
      </div>
      <ul className="map-page__legend" aria-label="Harita işaretçileri" style={{ background: token.colorBgElevated }}>
        {MAP_STATUS_OPTIONS.map(({ value, label }) => (
          <li key={value}>
            <span className={`work-order-pin work-order-pin--${value.toLowerCase()}`} aria-hidden="true" />
            {label}
          </li>
        ))}
        <li><span className="work-order-pin work-order-pin--overdue" aria-hidden="true" />Geciken iş</li>
      </ul>
    </section>
  );
}
