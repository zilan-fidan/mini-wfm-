import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { WorkOrderLocation } from '../types/work-order';
import './WorkOrderMap.css';

const ISTANBUL: LatLngTuple = [41.0082, 28.9784];

function MapResize() {
  const map = useMap();

  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  return null;
}

export type MapViewport = { center: LatLngTuple; zoom: number };

function MapBounds({ points }: { points: LatLngTuple[] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) {
      map.setView(ISTANBUL, 10);
    } else {
      map.fitBounds(points, { padding: [32, 32], maxZoom: 15, animate: false });
    }
  }, [map, points]);

  return null;
}

function LocationClicks({
  point,
  focusPoint,
  onChange,
}: {
  point?: LatLngTuple;
  focusPoint?: LatLngTuple;
  onChange: (value: WorkOrderLocation) => void;
}) {
  const map = useMapEvents({
    click: ({ latlng }) => {
      const { lat, lng } = latlng.wrap();
      onChange({ lat, lng });
    },
  });

  useEffect(() => {
    if (point && !map.getBounds().contains(point)) map.panTo(point);
  }, [map, point]);

  useEffect(() => {
    if (!focusPoint) return;
    map.setView(focusPoint, 16);
    map.getContainer().scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [map, focusPoint]);

  return null;
}

type Props = {
  points: LatLngTuple[];
  children?: ReactNode;
  initialViewport?: MapViewport;
  attribution?: string;
  tileUrl?: string;
  size?: 'compact' | 'detail' | 'full';
  focusPoint?: LatLngTuple;
  onSelect?: (value: WorkOrderLocation) => void;
};

export default function WorkOrderMap({ points, children, size, focusPoint, initialViewport, onSelect, tileUrl, attribution }: Props) {
  return (
    <MapContainer
      className={size ? `work-order-map work-order-map--${size}` : 'work-order-map'}
      center={initialViewport?.center ?? points[0] ?? ISTANBUL}
      zoom={initialViewport?.zoom ?? (points.length ? 15 : 10)}
      maxZoom={19}
      scrollWheelZoom={size === 'full'}
    >
      <MapResize />
      <TileLayer
        url={tileUrl || import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
        attribution={attribution || import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}
        maxZoom={19}
      />
      {!initialViewport && (!onSelect || size !== 'compact') && (
        <MapBounds points={points} />
      )}
      {onSelect && (
        <LocationClicks point={size === 'compact' ? points[0] : undefined} focusPoint={focusPoint} onChange={onSelect} />
      )}
      {children}
    </MapContainer>
  );
}
