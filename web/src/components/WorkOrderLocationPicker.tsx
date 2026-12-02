import { useQuery } from '@tanstack/react-query';
import { Button, Flex, Input, List, Typography } from 'antd';
import { useState } from 'react';
import { searchWorkOrderAddresses } from '../api/work-orders.api';
import { CircleMarker } from 'react-leaflet';
import type { LatLngTuple } from 'leaflet';
import type { WorkOrderLocation } from '../types/work-order';
import WorkOrderMap from './WorkOrderMap';

type Props = {
  id?: string;
  value?: WorkOrderLocation | null;
  onAddressSelect?: (address: string) => void;
  onChange?: (value: WorkOrderLocation | null) => void;
};

export default function WorkOrderLocationPicker({ id, value, onChange, onAddressSelect }: Props) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const [focusPoint, setFocusPoint] = useState<LatLngTuple>();
  const search = useQuery({
    queryKey: ['work-order-addresses', query],
    queryFn: ({ signal }) => searchWorkOrderAddresses(query, signal),
    enabled: query.length >= 3,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const point: LatLngTuple | null = value ? [value.lat, value.lng] : null;

  return (
    <Flex vertical gap={8}>
      <Input.Search
        id={id}
        aria-label="Adres ara"
        placeholder="Örn. Moda, Kadıköy"
        enterButton="Adres ara"
        value={input}
        maxLength={160}
        loading={search.isFetching}
        disabled={!onChange}
        onChange={(event) => {
          setInput(event.target.value);
          setQuery('');
          setTooShort(false);
        }}
        onSearch={(text, event) => {
          event?.preventDefault();
          const next = text.trim();
          setTooShort(next.length < 3);
          if (next.length < 3) return;
          if (next === query) void search.refetch();
          else setQuery(next);
        }}
      />
      {tooShort && <Typography.Text type="danger">Aramak için en az 3 karakter yazın.</Typography.Text>}
      {query && (
        <div aria-live="polite">
          {search.isFetching && <Typography.Text type="secondary">Adres aranıyor…</Typography.Text>}
          {search.isError && <Typography.Text type="danger">Adres araması başarısız oldu.</Typography.Text>}
          {search.isSuccess && (
            search.data.length === 0 ? (
              <Typography.Text type="secondary">Adres bulunamadı.</Typography.Text>
            ) : (
              <List
                size="small"
                bordered
                style={{ maxHeight: 144, overflowY: 'auto' }}
                dataSource={search.data}
                renderItem={({ lat, lng, label }) => (
                  <List.Item>
                    <Button
                      type="link"
                      style={{ padding: 0, whiteSpace: 'normal', height: 'auto', textAlign: 'start' }}
                      onClick={() => {
                        onChange?.({ lat, lng });
                        onAddressSelect?.(label);
                        setFocusPoint([lat, lng]);
                        setInput(label);
                        setQuery('');
                      }}
                    >
                      {label}
                    </Button>
                  </List.Item>
                )}
              />
            )
          )}
          <Typography.Link href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </Typography.Link>
        </div>
      )}
      <WorkOrderMap size="compact" focusPoint={focusPoint} points={point ? [point] : []} onSelect={onChange}>
        {point && <CircleMarker center={point} radius={8} interactive={false} fillOpacity={0.9} />}
      </WorkOrderMap>
      <Flex justify="space-between" align="center" gap={8}>
        <Typography.Text type="secondary">
          {value ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : 'Konumu seçmek için haritaya tıklayın.'}
        </Typography.Text>
        {point && <Button size="small" onClick={() => onChange?.(null)}>Konumu kaldır</Button>}
      </Flex>
    </Flex>
  );
}
