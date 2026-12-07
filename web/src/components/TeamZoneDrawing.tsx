import { Control, Draw, FeatureGroup, Polygon, drawLocal, geoJSON, type DrawEvents, type LeafletEvent } from 'leaflet';
import 'leaflet-draw';
import 'leaflet-draw/dist/leaflet.draw.css';
import type { Polygon as GeoJsonPolygon } from 'geojson';
import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';

type Props = {
  area: GeoJsonPolygon | undefined;
  onChange: (area: GeoJsonPolygon) => void;
  onActiveChange: (active: boolean) => void;
};

const zoneStyle = { color: '#1d4ed8', weight: 3, fillOpacity: 0.2 };

drawLocal.draw.toolbar.buttons.polygon = 'Poligon çiz';
drawLocal.draw.toolbar.actions = { title: 'Çizimi iptal et', text: 'İptal' };
drawLocal.draw.toolbar.finish = { title: 'Çizimi bitir', text: 'Bitir' };
drawLocal.draw.toolbar.undo = { title: 'Son köşeyi kaldır', text: 'Son köşeyi kaldır' };
drawLocal.draw.handlers.polygon.tooltip = {
  start: 'İlk köşeyi eklemek için haritaya tıkla.',
  cont: 'Yeni bir köşe eklemek için tıkla.',
  end: 'Poligonu kapatmak için ilk köşeye tıkla.',
};
drawLocal.edit.toolbar.buttons.edit = 'Köşeleri düzenle';
drawLocal.edit.toolbar.buttons.editDisabled = 'Düzenlenecek poligon yok';
drawLocal.edit.toolbar.actions.save = { title: 'Düzenlemeyi bitir', text: 'Düzenlemeyi bitir' };
drawLocal.edit.toolbar.actions.cancel = { title: 'Düzenlemeyi iptal et', text: 'İptal' };
drawLocal.edit.handlers.edit.tooltip = { text: 'Köşeleri sürükleyerek düzenle.', subtext: 'Bitince düzenlemeyi onayla.' };

export default function TeamZoneDrawing({ area, onChange, onActiveChange }: Props) {
  const map = useMap();
  const groupRef = useRef<FeatureGroup | null>(null);
  const renderedArea = useRef<GeoJsonPolygon | undefined>(undefined);

  useEffect(() => {
    const group = new FeatureGroup().addTo(map);
    groupRef.current = group;
    const control = new Control.Draw({
      draw: {
        polygon: { shapeOptions: zoneStyle },
        circle: false,
        circlemarker: false,
        marker: false,
        polyline: false,
        rectangle: false,
      },
      edit: { featureGroup: group, remove: false },
    });
    map.addControl(control);

    const publish = (layer: Polygon) => {
      const geometry = layer.toGeoJSON(false).geometry;
      if (geometry.type !== 'Polygon') return;
      renderedArea.current = geometry;
      onChange(geometry);
    };
    const created = (event: LeafletEvent) => {
      const { layer } = event as DrawEvents.Created;
      if (!(layer instanceof Polygon)) return;
      group.clearLayers();
      group.addLayer(layer);
      publish(layer);
    };
    const edited = (event: LeafletEvent) => {
      const { layers } = event as DrawEvents.Edited;
      layers.eachLayer((layer) => {
        if (layer instanceof Polygon) publish(layer);
      });
    };
    const start = () => onActiveChange(true);
    const stop = () => onActiveChange(false);
    map.on(Draw.Event.CREATED, created);
    map.on(Draw.Event.EDITED, edited);
    map.on('draw:drawstart draw:editstart', start);
    map.on('draw:drawstop draw:editstop', stop);

    return () => {
      map.off(Draw.Event.CREATED, created);
      map.off(Draw.Event.EDITED, edited);
      map.off('draw:drawstart draw:editstart', start);
      map.off('draw:drawstop draw:editstop', stop);
      map.removeControl(control);
      map.removeLayer(group);
      groupRef.current = null;
      renderedArea.current = undefined;
    };
  }, [map, onChange, onActiveChange]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group || renderedArea.current === area) return;
    group.clearLayers();
    if (area) geoJSON(area, { style: zoneStyle }).eachLayer((layer) => group.addLayer(layer));
    renderedArea.current = area;
  }, [area]);

  return null;
}
