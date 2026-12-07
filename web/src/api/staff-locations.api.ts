import type { WorkOrderLocation } from '../types/work-order';
import { http } from './http';

export type StaffLocation = {
  id: number;
  firstname: string;
  lastname: string;
  team: { id: number; name: string } | null;
  location: WorkOrderLocation;
  recordedAt: string;
};

export type NearbyStaff = StaffLocation & { distanceM: number };

export async function getLiveStaff(teamId: number | undefined, signal: AbortSignal) {
  const { data } = await http.get<StaffLocation[]>('/live/locations', {
    params: { teamId },
    signal,
    showErrorToast: false,
  });
  return data;
}

export async function getNearbyStaff(workOrderId: number, signal: AbortSignal) {
  const { data } = await http.get<NearbyStaff[]>(`/work-orders/${workOrderId}/nearby-staff`, {
    params: { radius: 5000 },
    signal,
    showErrorToast: false,
  });
  return data;
}
