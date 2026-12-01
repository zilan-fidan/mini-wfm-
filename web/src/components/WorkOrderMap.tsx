import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { WorkOrderLocation } from '../types/work-order';
import './WorkOrderMap.css';

const ISTANBUL: LatLngTuple = [41.0082, 28.9784];

function MapBounds({ points }: { points: LatLngTuple[] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) {
      map.setView(ISTANBUL, 10);
    } else {
      map.fitBounds(points, { padding: [32, 32], maxZoom: 15 });
    }
  }, [map, points]);

  return null;
}

function LocationClicks({
  point,
  onChange,
}: {
  point?: LatLngTuple;
  onChange: (value: WorkOrderLocation) => void;
}) {
  const map = useMapEvents({
    click: ({ latlng }) => {
      const { lat, lng } = latlng.wrap();
      onChange({ latitude: lat, longitude: lng });
    },
  });

  useEffect(() => {
    if (point && !map.getBounds().contains(point)) map.panTo(point);
  }, [map, point]);

  return null;
}

type Props = {
  points: LatLngTuple[];
  children?: ReactNode;
  size?: 'compact' | 'detail';
  onSelect?: (value: WorkOrderLocation) => void;
};

export default function WorkOrderMap({ points, children, size, onSelect }: Props) {
  return (
    <MapContainer
      className={size ? `work-order-map work-order-map--${size}` : 'work-order-map'}
      center={points[0] ?? ISTANBUL}
      zoom={points.length ? 15 : 10}
      scrollWheelZoom={false}
    >
      <TileLayer
        url={import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
        attribution={import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}
        maxZoom={19}
      />
      {onSelect ? <LocationClicks point={points[0]} onChange={onSelect} /> : <MapBounds points={points} />}
      {children}
    </MapContainer>
  );
}
