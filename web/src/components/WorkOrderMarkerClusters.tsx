import { divIcon, marker, markerClusterGroup } from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import { useEffect, useState } from 'react';
import { Popup, useMap } from 'react-leaflet';
import { Link } from 'react-router';
import type { MapWorkOrder } from '../types/work-order';
import { PRIORITY_LABELS, STATUS_LABELS } from '../utils/work-order';
import { PriorityBadge, StatusBadge } from './WorkOrderTags';

export default function WorkOrderMarkerClusters({ orders }: { orders: MapWorkOrder[] }) {
  const map = useMap();
  const [selected, setSelected] = useState<MapWorkOrder | null>(null);

  useEffect(() => {
    const group = markerClusterGroup({
      maxClusterRadius: 48,
      showCoverageOnHover: false,
      iconCreateFunction: (cluster) => divIcon({
        className: 'work-order-pin-cluster',
        html: String(cluster.getChildCount()),
        iconSize: [36, 36],
      }),
    });

    group.addLayers(orders.map((order) => marker([order.location.lat, order.location.lng], {
      icon: divIcon({
        className: `work-order-pin work-order-pin--${order.status.toLowerCase()}${order.isOverdue ? ' work-order-pin--overdue' : ''}`,
        iconSize: [20, 20],
      }),
      title: `${order.code} · ${order.title} · ${STATUS_LABELS[order.status]} · ${PRIORITY_LABELS[order.priority]}${order.isOverdue ? ' · Gecikti' : ''}`,
    }).on('click', () => setSelected(order))));
    group.addTo(map);
    return () => {
      map.removeLayer(group);
      group.clearLayers();
    };
  }, [map, orders]);

  if (!selected) return null;
  const order = orders.find(({ id }) => id === selected.id) ?? selected;

  return (
    <Popup
      key={order.id}
      position={[order.location.lat, order.location.lng]}
      offset={[0, -10]}
      eventHandlers={{ remove: () => setSelected((current) => current?.id === order.id ? null : current) }}
    >
      <div className="work-order-map-popup">
        <strong>{order.code}</strong>
        <span>{order.title}</span>
        <span><StatusBadge status={order.status} /> <PriorityBadge priority={order.priority} /></span>
        <span>{order.teamName ?? 'Ekibe atanmadı'}</span>
        <Link to={`/work-orders/${order.id}`}>Detaya git</Link>
      </div>
    </Popup>
  );
}
