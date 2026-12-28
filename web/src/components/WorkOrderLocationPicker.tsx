import { skipToken, useQuery } from '@tanstack/react-query';
import { AutoComplete, Button, Flex, Input, Typography } from 'antd';
import { divIcon } from 'leaflet';
import type { LatLngTuple, Marker as LeafletMarker } from 'leaflet';
import { useEffect, useState } from 'react';
import { Marker } from 'react-leaflet';
import { searchWorkOrderAddresses } from '../api/work-orders.api';
import type { WorkOrderLocation } from '../types/work-order';
import WorkOrderMap from './WorkOrderMap';

const locationIcon = divIcon({
  className: 'work-order-location-pin',
  iconSize: [28, 28],
  iconAnchor: [14, 28],
});

type Props = {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  value?: WorkOrderLocation | null;
  allowRemove?: boolean;
  onAddressSelect?: (address: string) => void;
  onChange?: (value: WorkOrderLocation | null) => void;
};

export default function WorkOrderLocationPicker({
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  value,
  onChange,
  onAddressSelect,
  allowRemove = true,
}: Props) {
  const [input, setInput] = useState('');
  const [searchText, setSearchText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [focusPoint, setFocusPoint] = useState<LatLngTuple>();
  const trimmed = searchText.trim();
  const query = trimmed.length >= 3 && trimmed === debouncedQuery ? trimmed : '';
  const search = useQuery({
    queryKey: ['work-order-addresses', query],
    queryFn: query && onChange
      ? ({ signal }) => searchWorkOrderAddresses(query, signal)
      : skipToken,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const nextQuery = searchText.trim();
    if (nextQuery.length < 3) return;
    const timeout = setTimeout(() => setDebouncedQuery(nextQuery), 400);
    return () => clearTimeout(timeout);
  }, [searchText]);

  const point: LatLngTuple | null = value ? [value.lat, value.lng] : null;
  const options = (search.data ?? []).map((result, index) => ({
    value: String(index),
    label: result.label,
    location: { lat: result.lat, lng: result.lng },
  }));

  return (
    <Flex vertical gap={8}>
      <AutoComplete
        id={id}
        aria-label="Adres ara"
        aria-describedby={describedBy}
        aria-invalid={invalid}
        placeholder="Örn. Moda, Kadıköy"
        value={input}
        options={options}
        disabled={!onChange}
        filterOption={false}
        onChange={(text) => {
          setInput(text);
          setSearchText(text);
          setDebouncedQuery('');
        }}
        onSelect={(_, { label, location }) => {
          setInput(label);
          setSearchText('');
          setDebouncedQuery('');
          onChange?.(location);
          onAddressSelect?.(label);
          setFocusPoint([location.lat, location.lng]);
        }}
      >
        <Input maxLength={160} />
      </AutoComplete>
      <div aria-live="polite">
        {query && search.isFetching && <Typography.Text type="secondary">Adres aranıyor…</Typography.Text>}
        {query && search.isError && <Typography.Text type="danger">Adres araması başarısız oldu.</Typography.Text>}
        {query && search.isSuccess && search.data.length === 0 && (
          <Typography.Text type="secondary">Adres bulunamadı.</Typography.Text>
        )}
      </div>
      <WorkOrderMap size="compact" focusPoint={focusPoint} points={point ? [point] : []} onSelect={onChange}>
        {point && (
          <Marker
            position={point}
            icon={locationIcon}
            title="İş emri konumu"
            alt="İş emri konumu"
            draggable={Boolean(onChange)}
            eventHandlers={{
              dragend: (event) => {
                const { lat, lng } = (event.target as LeafletMarker).getLatLng().wrap();
                onChange?.({ lat, lng });
              },
            }}
          />
        )}
      </WorkOrderMap>
      <Flex justify="space-between" align="center" gap={8}>
        <Typography.Text type="secondary">
          {value ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : 'Konumu seçmek için haritaya tıklayın.'}
        </Typography.Text>
        {allowRemove && point && onChange && (
          <Button size="small" onClick={() => {
            setFocusPoint(undefined);
            onChange(null);
          }}>
            Konumu kaldır
          </Button>
        )}
      </Flex>
    </Flex>
  );
}
