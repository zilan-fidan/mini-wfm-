import type { DashboardSummary } from '../types/dashboard-summary';
import { http } from './http';

export async function getDashboardSummary() {
  const { data } = await http.get<DashboardSummary>('/dashboard/summary', { showErrorToast: false });
  return data;
}
