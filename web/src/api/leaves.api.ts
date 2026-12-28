import { http } from './http';

export const LEAVE_TYPES = { ANNUAL: 'Yıllık', SICK: 'Hastalık', UNPAID: 'Ücretsiz', OTHER: 'Diğer' } as const;
export const LEAVE_STATUSES = {
  PENDING: 'Bekliyor', APPROVED: 'Onaylandı', REJECTED: 'Reddedildi', CANCELLED: 'İptal', EXPIRED: 'Süresi doldu',
} as const;

export type LeaveStatus = keyof typeof LEAVE_STATUSES;
export type LeavePayload = {
  workforceUserId: number;
  type: keyof typeof LEAVE_TYPES;
  startDate: string;
  endDate: string;
  reason?: string;
};

export type Leave = Omit<LeavePayload, 'reason'> & {
  id: number;
  createdById: number;
  createdBy?: { username: string } | null;
  workforceUser?: { firstname: string; lastname: string };
  workdays: number;
  status: LeaveStatus;
  reason: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
};

export type LeaveFilters = {
  status?: LeaveStatus;
  workforceUserId?: number;
  from?: string;
  to?: string;
  limit: number;
  page: number;
};

export async function listLeaves(params: LeaveFilters) {
  const { data } = await http.get<{ items: Leave[]; total: number }>('/leaves', { params, showErrorToast: false });
  return data;
}

export async function getLeave(id: number) {
  const { data } = await http.get<Leave>(`/leaves/${id}`, { showErrorToast: false });
  return data;
}

export async function createLeave(payload: LeavePayload) {
  const { data } = await http.post<Leave>('/leaves', payload, { showErrorToast: false });
  return data;
}

export async function decideLeave(id: number, action: 'approve' | 'reject' | 'cancel', note?: string) {
  const { data } = await http.post<Leave>(`/leaves/${id}/${action}`, { note }, { showErrorToast: false });
  return data;
}
