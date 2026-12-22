import { http } from './http';

export const vehicleTypes = {
  PICKUP_4X4: '4x4',
  BUCKET_TRUCK: 'Sepetli',
  VAN: 'Panelvan',
  CAR: 'Binek',
  TRUCK: 'Kamyon',
} as const;

export const vehicleStatuses = {
  IN_SERVICE: 'Mevcut',
  MAINTENANCE: 'Bakımda',
  OUT_OF_SERVICE: 'Hizmet Dışı',
} as const;

// Hesaplanır: aracın ekibinin devam eden bir işi varsa çalışıyor; ekipsiz veya hizmette olmayan araçta null
export const vehicleWorkStatuses = { WORKING: 'Aktif Çalışıyor', AVAILABLE: 'Müsait' } as const;

export type Vehicle = {
  id: number;
  plate: string;
  name: string;
  type: keyof typeof vehicleTypes;
  status: keyof typeof vehicleStatuses;
  odometerKm: number | null;
  trackingDeviceId: string | null;
  contractor: string | null;
  teamId: number | null;
  teamName: string | null;
  warehouseId: number | null;
  warehouseCode: string | null;
  workStatus: keyof typeof vehicleWorkStatuses | null;
  createdAt: string;
  updatedAt: string;
};

export type VehicleInput = Pick<Vehicle,
  'plate' | 'name' | 'type' | 'status' | 'odometerKm' | 'trackingDeviceId' | 'contractor' | 'teamId' | 'warehouseId'>;

export const vehiclesKey = ['vehicles'] as const;

export async function listVehicles(signal?: AbortSignal) {
  return (await http.get<Vehicle[]>('/vehicles', { signal })).data;
}

export async function saveVehicle(input: VehicleInput, id?: number) {
  const { data } = id === undefined
    ? await http.post<Vehicle>('/vehicles', input)
    : await http.patch<Vehicle>(`/vehicles/${id}`, input);
  return data;
}

// 06GBL363 → "06 GBL 363"
export function formatPlate(plate: string) {
  const match = /^(\d{2})([A-Z]+)(\d+)$/.exec(plate);
  return match ? `${match[1]} ${match[2]} ${match[3]}` : plate;
}
