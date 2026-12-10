import { http } from './http';
import type { WorkOrderAttachment } from '../types/work-order';

function attachmentsPath(workOrderId: number) {
  return `/work-orders/${workOrderId}/attachments`;
}

export async function listWorkOrderAttachments(workOrderId: number, signal?: AbortSignal) {
  const { data } = await http.get<WorkOrderAttachment[]>(attachmentsPath(workOrderId), {
    signal,
    showErrorToast: false,
  });
  return data;
}

export async function uploadWorkOrderAttachment(workOrderId: number, file: File) {
  const form = new FormData();
  form.append('file', file);
  const { data } = await http.post<WorkOrderAttachment>(attachmentsPath(workOrderId), form, { showErrorToast: false });
  return data;
}

export async function downloadWorkOrderAttachment(workOrderId: number, attachmentId: number) {
  const { data } = await http.get<Blob>(`${attachmentsPath(workOrderId)}/${attachmentId}/download`, {
    responseType: 'blob',
    showErrorToast: false,
  });
  return data;
}

export async function deleteWorkOrderAttachment(workOrderId: number, attachmentId: number) {
  await http.delete(`${attachmentsPath(workOrderId)}/${attachmentId}`, { showErrorToast: false });
}
