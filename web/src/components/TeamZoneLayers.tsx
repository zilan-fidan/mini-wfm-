import { GeoJSON, Pane, Tooltip } from 'react-leaflet';
import type { TeamZone } from '../api/zones.api';
import { teamColor } from '../utils/team-color';

type Props = {
  zones: TeamZone[];
  teams?: { value: number; label: string }[];
  background?: boolean;
};

export default function TeamZoneLayers({ zones, teams, background = false }: Props) {
  const names = new Map(teams?.map(({ value, label }) => [value, label]));

  return (
    <Pane name="team-zones" style={{ zIndex: 350, pointerEvents: background ? 'none' : undefined }}>
      {zones.map(({ id, teamId, area }) => {
        const color = background ? '#64748b' : teamColor(teamId);
        return (
          <GeoJSON
            key={`${id}:${JSON.stringify(area.coordinates)}`}
            data={area}
            interactive={!background}
            style={{ color, weight: background ? 1 : 2, opacity: background ? 0.5 : 0.9, fillOpacity: background ? 0.09 : 0.2 }}
          >
            {!background && <Tooltip sticky>{names.get(teamId) ?? `Ekip #${teamId}`}</Tooltip>}
          </GeoJSON>
        );
      })}
    </Pane>
  );
}
