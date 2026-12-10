import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, Popconfirm, Skeleton, Typography } from 'antd';
import type { Polygon } from 'geojson';
import type { LatLngTuple } from 'leaflet';
import { GeoJSON } from 'react-leaflet';
import { extractErrorMessage } from '../api/http';
import { deleteTeamZone, listZones, saveTeamZone, zonesQueryKey, type TeamZone } from '../api/zones.api';
import TeamZoneDrawing from './TeamZoneDrawing';
import TeamZoneLayers from './TeamZoneLayers';
import WorkOrderMap from './WorkOrderMap';

type Props = { teamId: number; canEdit: boolean };

export default function TeamZonePanel({ teamId, canEdit }: Props) {
  const queryClient = useQueryClient();
  const zones = useQuery({ queryKey: zonesQueryKey, queryFn: ({ signal }) => listZones(signal) });
  const saved = zones.data?.find((zone) => zone.teamId === teamId);
  const [draft, setDraft] = useState<Polygon>();
  const [drawingActive, setDrawingActive] = useState(false);

  const mutation = useMutation({
    mutationFn: async (area: Polygon | null) => {
      if (area) return saveTeamZone(teamId, area);
      await deleteTeamZone(teamId);
      return null;
    },
    onSuccess: async (zone: TeamZone | null) => {
      await queryClient.cancelQueries({ queryKey: zonesQueryKey });
      queryClient.setQueryData<TeamZone[]>(zonesQueryKey, (current = []) => [
        ...current.filter((item) => item.teamId !== teamId),
        ...(zone ? [zone] : []),
      ]);
      setDraft(undefined);
      void queryClient.invalidateQueries({ queryKey: zonesQueryKey });
    },
  });

  const savedArea = saved?.area;
  const points = useMemo<LatLngTuple[]>(
    () => savedArea?.coordinates[0]?.map(([lng, lat]) => [lat, lng]) ?? [],
    [savedArea],
  );

  if (zones.isPending) return <Skeleton active />;
  if (!zones.data) {
    return (
      <Alert
        type="error"
        showIcon
        message="Bölgeler yüklenemedi."
        action={<Button size="small" onClick={() => void zones.refetch()}>Tekrar dene</Button>}
      />
    );
  }

  return (
    <Card className="page-card">
      <Flex vertical gap={12}>
        {canEdit && (
          <Flex wrap gap={8} align="center">
            <Button
              type="primary"
              disabled={!draft || drawingActive || mutation.isPending}
              loading={mutation.isPending && mutation.variables !== null}
              onClick={() => draft && mutation.mutate(draft)}
            >
              Bölgeyi kaydet
            </Button>
            {draft && (
              <Button disabled={drawingActive || mutation.isPending} onClick={() => {
                setDraft(undefined);
                mutation.reset();
              }}>
                Taslağı geri al
              </Button>
            )}
            {saved && (
              <Popconfirm title="Ekibin bölgesi silinsin mi?" okText="Sil" cancelText="Vazgeç" onConfirm={() => mutation.mutate(null)}>
                <Button danger disabled={drawingActive || mutation.isPending} loading={mutation.isPending && mutation.variables === null}>
                  Bölgeyi sil
                </Button>
              </Popconfirm>
            )}
          </Flex>
        )}
        {mutation.isError && <Alert type="error" showIcon message={extractErrorMessage(mutation.error)} />}
        {mutation.isSuccess && <Alert type="success" showIcon message={mutation.data ? 'Bölge kaydedildi.' : 'Bölge silindi.'} />}
        {canEdit ? (
          <Typography.Text type="secondary">
            Haritadaki poligon aracıyla bölge çiz. Köşeleri değiştirmek için düzenleme aracını kullan ve ardından bölgeyi kaydet.
          </Typography.Text>
        ) : !saved && <Typography.Text type="secondary">Bu ekip için bölge tanımlanmamış.</Typography.Text>}
        <div inert={mutation.isPending}>
          <WorkOrderMap points={points} size="detail">
            <TeamZoneLayers zones={zones.data.filter((zone) => zone.teamId !== teamId)} background />
            {canEdit ? (
              <TeamZoneDrawing area={draft ?? savedArea} onChange={setDraft} onActiveChange={setDrawingActive} />
            ) : savedArea && (
              <GeoJSON key={JSON.stringify(savedArea.coordinates)} data={savedArea} />
            )}
          </WorkOrderMap>
        </div>
      </Flex>
    </Card>
  );
}
