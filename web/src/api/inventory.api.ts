import { http } from './http';

export const warehouseTypes = { CENTRAL: 'Merkez', REGIONAL: 'Bölge', VEHICLE: 'Araç' } as const;
export const materialUnits = { PIECE: 'Adet', METER: 'Metre', KG: 'Kilogram' } as const;

export type Warehouse = {
  id: number;
  code: string;
  name: string;
  type: keyof typeof warehouseTypes;
  location: { lat: number; lng: number } | null;
  teamId: number | null;
  active: boolean;
};

export type Material = {
  id: number;
  code: string;
  name: string;
  unit: keyof typeof materialUnits;
  isKit: boolean;
  active: boolean;
};

export type WarehouseLink = {
  fromWarehouseId: number;
  toWarehouseId: number;
  transferHours: number;
};

export type ComponentInput = { componentId: number; quantity: number };

const quiet = { showErrorToast: false };

export async function listWarehouses() {
  return (await http.get<Warehouse[]>('/warehouses', quiet)).data;
}

export async function listMaterials() {
  return (await http.get<Material[]>('/materials', quiet)).data;
}

export function saveWarehouse(input: Omit<Warehouse, 'id'>, id?: number) {
  return id === undefined
    ? http.post<Warehouse>('/warehouses', input, quiet)
    : http.patch<Warehouse>(`/warehouses/${id}`, input, quiet);
}

export function saveMaterial(input: Omit<Material, 'id'>, id?: number) {
  return id === undefined
    ? http.post<Material>('/materials', input, quiet)
    : http.patch<Material>(`/materials/${id}`, input, quiet);
}

export function deleteWarehouse(id: number) {
  return http.delete(`/warehouses/${id}`, quiet);
}

export function deleteMaterial(id: number) {
  return http.delete(`/materials/${id}`, quiet);
}

export async function listWarehouseLinks(id: number) {
  return (await http.get<WarehouseLink[]>(`/warehouses/${id}/links`, quiet)).data;
}

export function saveWarehouseLink(id: number, link: Omit<WarehouseLink, 'fromWarehouseId'>, editing: boolean) {
  const { toWarehouseId, transferHours } = link;
  return editing
    ? http.patch<WarehouseLink>(`/warehouses/${id}/links/${toWarehouseId}`, { transferHours }, quiet)
    : http.post<WarehouseLink>(`/warehouses/${id}/links`, link, quiet);
}

export function deleteWarehouseLink(id: number, targetId: number) {
  return http.delete(`/warehouses/${id}/links/${targetId}`, quiet);
}

export async function listMaterialComponents(id: number) {
  return (await http.get<ComponentInput[]>(`/materials/${id}/components`, quiet)).data;
}

export function replaceMaterialComponents(id: number, components: ComponentInput[]) {
  return http.put(`/materials/${id}/components`, { components }, quiet);
}

export async function listMaterialSubstitutes(id: number) {
  const { data } = await http.get<{ materialId: number; substituteId: number }[]>(`/materials/${id}/substitutes`, quiet);
  return data.map(({ substituteId }) => substituteId);
}

export function replaceMaterialSubstitutes(id: number, substituteIds: number[]) {
  return http.put(`/materials/${id}/substitutes`, { substituteIds }, quiet);
}
