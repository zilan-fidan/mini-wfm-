import { useQuery } from '@tanstack/react-query';
import { listWorkOrderAttachments } from '../api/work-order-attachments.api';
import { listWorkOrderComments } from '../api/work-orders.api';

export const workOrderCommentKey = (id: number) => ['work-orders', 'comments', id] as const;
export const workOrderAttachmentKey = (id: number) => ['work-orders', 'attachments', id] as const;

export function useWorkOrderComments(id: number, page: number, enabled = true) {
  return useQuery({
    queryKey: [...workOrderCommentKey(id), page],
    queryFn: ({ signal }) => listWorkOrderComments(id, page, signal),
    enabled,
  });
}

export function useWorkOrderAttachments(id: number) {
  return useQuery({
    queryKey: workOrderAttachmentKey(id),
    queryFn: ({ signal }) => listWorkOrderAttachments(id, signal),
  });
}
