import type { Polygon } from 'geojson';
import { http } from './http';

export type TeamZone = {
  id: number;
  teamId: number;
  area: Polygon;
  createdAt: string;
  updatedAt: string;
};

export const zonesQueryKey = ['zones'] as const;

export async function listZones(signal?: AbortSignal) {
  const { data } = await http.get<TeamZone[]>('/zones', { signal });
  return data;
}

export async function saveTeamZone(teamId: number, area: Polygon) {
  const { data } = await http.put<TeamZone>(`/teams/${teamId}/zone`, area, { showErrorToast: false });
  return data;
}

export async function deleteTeamZone(teamId: number) {
  await http.delete(`/teams/${teamId}/zone`, { showErrorToast: false });
}
