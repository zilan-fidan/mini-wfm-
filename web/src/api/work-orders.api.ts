import { http } from './http';
import type { WorkOrderComment } from '../types/work-order';
import type { PaginatedResponse } from '../types/pagination';
import type {ChangeStatusPayload,CreateWorkOrderPayload,ListWorkOrdersParams,TeamSuggestions,UpdateWorkOrderPayload,WorkOrder,WorkOrderDetail,WorkOrderRecord,WorkOrderHistoryItem,WorkOrderLocation,WorkOrdersMapFilters,WorkOrdersMapResponse,} from '../types/work-order';

export async function listWorkOrders(params: ListWorkOrdersParams, signal?: AbortSignal): Promise<PaginatedResponse<WorkOrder>> {
  const { data } = await http.get<PaginatedResponse<WorkOrder>>('/work-orders', {
    params,
    signal,
    paramsSerializer: { indexes: null }, // status=OPEN&status=ASSIGNED
  });
  return data;
}

export async function getWorkOrdersMap(
  bbox: string,
  filters: WorkOrdersMapFilters,
  signal?: AbortSignal,
): Promise<WorkOrdersMapResponse> {
  const { data } = await http.get<WorkOrdersMapResponse>('/work-orders/map', {
    params: { bbox, ...filters, overdue: filters.overdue || undefined },
    paramsSerializer: { indexes: null },
    signal,
  });
  return data;
}

export async function getWorkOrder(id: number | string): Promise<WorkOrderDetail> {
  const { data } = await http.get<WorkOrderDetail>(`/work-orders/${id}`);
  return data;
}

export async function createWorkOrder(payload: CreateWorkOrderPayload): Promise<WorkOrderRecord> {
  const { data } = await http.post<WorkOrderRecord>('/work-orders', payload);
  return data;
}

export async function updateWorkOrder(id: number, payload: UpdateWorkOrderPayload): Promise<WorkOrderRecord> {
  const { data } = await http.patch<WorkOrderRecord>(`/work-orders/${id}`, payload);
  return data;
}

export async function changeWorkOrderStatus(id: number, payload: ChangeStatusPayload): Promise<WorkOrderRecord> {
  const { data } = await http.patch<WorkOrderRecord>(`/work-orders/${id}/status`, payload);
  return data;
}

export async function getWorkOrderHistory(id: number | string): Promise<WorkOrderHistoryItem[]> {
  const { data } = await http.get<WorkOrderHistoryItem[]>(`/work-orders/${id}/history`);
  return data;
}

export async function getTeamSuggestions(id: number | string, signal?: AbortSignal): Promise<TeamSuggestions> {
  const { data } = await http.get<TeamSuggestions>(`/work-orders/${id}/team-suggestions`, { signal });
  return data;
}

export async function searchWorkOrderAddresses(query: string, signal?: AbortSignal) {
  const { data } = await http.get<(WorkOrderLocation & { label: string })[]>('/work-order-addresses', {
    params: { q: query },
    signal,
  });
  return data;
}

export async function listWorkOrderComments(workOrderId: number, page: number, signal?: AbortSignal) {
  const { data } = await http.get<PaginatedResponse<WorkOrderComment>>(
    `/work-orders/${workOrderId}/comments`,
    { params: { page }, signal, showErrorToast: false },
  );
  return data;
}

export async function createWorkOrderComment(workOrderId: number, body: string) {
  const { data } = await http.post<WorkOrderComment>(`/work-orders/${workOrderId}/comments`, { body });
  return data;
}

export async function updateWorkOrderComment(workOrderId: number, commentId: number, body: string) {
  const { data } = await http.patch<WorkOrderComment>(
    `/work-orders/${workOrderId}/comments/${commentId}`, { body },
  );
  return data;
}

export async function deleteWorkOrderComment(workOrderId: number, commentId: number) {
  await http.delete(`/work-orders/${workOrderId}/comments/${commentId}`);
}
