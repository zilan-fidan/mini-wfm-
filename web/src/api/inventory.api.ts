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

export const warehouseKey = ['inventory', 'warehouses'] as const;
export const materialKey = ['inventory', 'materials'] as const;
export const stockKey = ['inventory', 'stock'] as const;
export const movementsKey = ['inventory', 'movements'] as const;
export const graphKey = ['inventory', 'graph'] as const;

type Page<T> = { items: T[]; total: number; page: number; limit: number };
export type MaterialLine = { materialId: number; quantity: number };
export type StockRow = MaterialLine & Pick<Material, 'code' | 'name' | 'unit'>;
export const movementLabels = { IN: 'Giriş', OUT: 'Çıkış', TRANSFER: 'Transfer', CONSUME: 'Kullanım' } as const;
export type MovementType = keyof typeof movementLabels;
export type Movement = MaterialLine & {
  id: number; type: MovementType; fromWarehouseId: number | null; toWarehouseId: number | null;
  workOrderId: number | null; note: string | null; createdAt: string;
};
type GraphMaterial = Pick<Material, 'id' | 'code' | 'unit' | 'isKit'>;
type GraphQuantity = { material: GraphMaterial; quantity: number };
type GraphReference = { id: number; code: string };
type Impact = {
  kits: (GraphReference & { steps: number })[];
  workOrders: (GraphReference & { quantity: number; via: (GraphQuantity & { direct: boolean })[] })[];
  totalQuantity: number;
};
type MaterialSources = {
  vehicle: GraphReference;
  shortages: {
    material: GraphMaterial; required: number; available: number; missing: number;
    sources: {
      material: GraphMaterial; warehouse: GraphReference; substitute: boolean;
      available: number; hours: number; route: string[];
    }[];
  }[];
};

export async function getWarehouse(id: number) {
  return (await http.get<Warehouse>(`/warehouses/${id}`, quiet)).data;
}

export async function getMaterial(id: number) {
  return (await http.get<Material>(`/materials/${id}`, quiet)).data;
}

export async function listStock(id: number, params: { page: number; search?: string; hideZero: boolean }) {
  return (await http.get<Page<StockRow>>(`/warehouses/${id}/stock`, { ...quiet, params })).data;
}

export async function listMovements(params: { page: number; warehouseId?: number; materialId?: number; workOrderId?: number; type?: MovementType; from?: string; to?: string }) {
  return (await http.get<Page<Movement>>('/stock/movements', { ...quiet, params })).data;
}

export function changeStock(type: 'in' | 'out' | 'transfer', warehouseId: number,
  { toWarehouseId, ...input }: MaterialLine & { note?: string; toWarehouseId?: number }) {
  const body = type === 'transfer' ? { ...input, fromWarehouseId: warehouseId, toWarehouseId } : { ...input, warehouseId };
  return http.post(`/stock/${type}`, body, quiet);
}

export async function getBom(id: number) {
  return (await http.get<{ components: GraphQuantity[] }>(`/materials/${id}/bom`, quiet)).data;
}

export async function getImpact(id: number) {
  return (await http.get<Impact>(`/materials/${id}/impact`, quiet)).data;
}

export async function listWorkOrderMaterials(id: number) {
  return (await http.get<MaterialLine[]>(`/work-orders/${id}/materials`, quiet)).data;
}

export function replaceWorkOrderMaterials(id: number, materials: MaterialLine[]) {
  return http.put(`/work-orders/${id}/materials`, { materials }, quiet);
}

export function consumeWorkOrderMaterial(id: number, input: MaterialLine) {
  return http.post(`/work-orders/${id}/materials/consume`, input, quiet);
}

export async function getMaterialSources(id: number) {
  return (await http.get<MaterialSources>(`/work-orders/${id}/material-sources`, quiet)).data;
}

export function inventoryId(value: string | null | undefined) {
  const id = Number(value);
  return value && /^[1-9]\d*$/.test(value) && id <= 2147483647 ? id : undefined;
}
