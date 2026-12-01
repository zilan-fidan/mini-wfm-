import { divIcon, marker, markerClusterGroup } from 'leaflet';
import type { LatLngTuple, LeafletEvent, MarkerCluster } from 'leaflet';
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
  markers: { order: WorkOrder; point: LatLngTuple }[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onOpenGroup: (ids: number[]) => void;
  groupOpen: boolean;
};

export default function WorkOrderMarkerClusters({ markers, selectedId, onSelect, onOpenGroup, groupOpen }: Props) {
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
      zoomToBoundsOnClick: false,
      spiderfyOnMaxZoom: false,
      iconCreateFunction: (cluster) => divIcon({
        className: 'work-order-pin-cluster',
        html: String(cluster.getChildCount()),
        iconSize: [36, 36],
      }),
    });
    const idsByLayer = new Map(layers.map(({ order, layer }) => [layer, order.id]));
    const openGroup = (event: LeafletEvent) => {
      const layer = event.layer as MarkerCluster;
      const children = layer.getAllChildMarkers();
      if (groupOpen && children.length === layers.length) {
        layer.spiderfy();
        return;
      }
      const ids = children.flatMap((child) => {
        const id = idsByLayer.get(child);
        return id === undefined ? [] : [id];
      });
      onOpenGroup(ids);
    };
    group.on('clusterclick', openGroup);
    group.addLayers(layers.map(({ layer }) => layer));
    group.addTo(map);
    const first = layers[0]?.layer;
    if (groupOpen && first && layers.every(({ layer }) => layer.getLatLng().equals(first.getLatLng(), 0))) {
      group.zoomToShowLayer(first, () => {});
    }
    return () => {
      group.off('clusterclick', openGroup);
      map.removeLayer(group);
      group.clearLayers();
    };
  }, [map, layers, groupOpen, onOpenGroup]);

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
