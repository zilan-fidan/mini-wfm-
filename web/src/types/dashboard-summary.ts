export interface DashboardSummary {
  openWorkOrders: number;
  overdueWorkOrders: number;
  completedToday: number;
  staffOnShiftToday: { onShift: number; activeTotal: number };
  pendingLeaves: number;
  onLeaveToday: number;
  last7Days: { date: string; opened: number; completed: number }[];
  byTeam: { teamId: number; teamName: string; openWorkOrders: number; overdueWorkOrders: number }[];
  generatedAt: string;
}
