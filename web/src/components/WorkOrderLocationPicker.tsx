import { Button, Flex, Typography } from 'antd';
import { CircleMarker } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import type { WorkOrderLocation } from '../types/work-order';
import WorkOrderMap from './WorkOrderMap';

type Props = {
  id?: string;
  value?: WorkOrderLocation | null;
  onChange?: (value: WorkOrderLocation | null) => void;
};

export default function WorkOrderLocationPicker({ id, value, onChange }: Props) {
  const point: LatLngTuple | null = value ? [value.latitude, value.longitude] : null;

  return (
    <Flex id={id} vertical gap={8}>
      <WorkOrderMap size="compact" points={point ? [point] : []} onSelect={onChange}>
        {point && <CircleMarker center={point} radius={8} interactive={false} fillOpacity={0.9} />}
      </WorkOrderMap>
      <Flex justify="space-between" align="center" gap={8}>
        <Typography.Text type="secondary">
          {value ? `${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}` : 'Konumu seçmek için haritaya tıklayın.'}
        </Typography.Text>
        {point && <Button size="small" onClick={() => onChange?.(null)}>Konumu kaldır</Button>}
      </Flex>
    </Flex>
  );
}
