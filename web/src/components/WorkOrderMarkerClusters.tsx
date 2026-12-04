import { divIcon, marker, markerClusterGroup } from 'leaflet';
import type { LatLngTuple } from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import { useEffect, useMemo } from 'react';
import { useMap } from 'react-leaflet';
import type { WorkOrder } from '../types/work-order';

const icons = {
  regular: divIcon({ className: 'work-order-pin', iconSize: [20, 20] }),
  overdue: divIcon({ className: 'work-order-pin work-order-pin--overdue', iconSize: [20, 20] }),
  selected: divIcon({ className: 'work-order-pin work-order-pin--selected', iconSize: [24, 24] }),
  selectedOverdue: divIcon({
    className: 'work-order-pin work-order-pin--overdue work-order-pin--selected',
    iconSize: [24, 24],
  }),
};

type Props = {
  markers: { order: Pick<WorkOrder, 'id' | 'code' | 'title' | 'isOverdue'>; point: LatLngTuple }[];
  selectedId: number | null;
  onSelect: (id: number) => void;
};

export default function WorkOrderMarkerClusters({ markers, selectedId, onSelect }: Props) {
  const map = useMap();
  const layers = useMemo(() => markers.map(({ order, point }) => ({
    order,
    layer: marker(point, {
      icon: order.isOverdue ? icons.overdue : icons.regular,
      title: `${order.code} · ${order.title}`,
    }).on('click', () => onSelect(order.id)),
  })), [markers, onSelect]);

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
    group.addLayers(layers.map(({ layer }) => layer));
    group.addTo(map);
    return () => {
      map.removeLayer(group);
      group.clearLayers();
    };
  }, [map, layers]);

  useEffect(() => {
    for (const { order, layer } of layers) {
      const isSelected = order.id === selectedId;
      const icon = order.isOverdue
        ? (isSelected ? icons.selectedOverdue : icons.overdue)
        : (isSelected ? icons.selected : icons.regular);
      if (layer.getIcon() !== icon) layer.setIcon(icon);
    }
  }, [layers, selectedId]);

  return null;
}
