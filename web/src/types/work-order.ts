import type { TeamSummary } from './workforce-user';

export type WorkOrderStatus = 'OPEN' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type WorkOrderPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type WorkOrderLocation = { lat: number; lng: number };

// Liste satırı: ekip özeti ve gecikme bilgisiyle gelir
export type WorkOrder = {
  id: number;
  code: string;
  title: string;
  description: string | null;
  status: WorkOrderStatus;
  priority: WorkOrderPriority;
  dueAt: string;
  createdAt: string;
  updatedAt: string;
  location: WorkOrderLocation | null;
  address: string | null;
  version: number; // iyimser kilit: güncellemede geri gönderilir
  team: TeamSummary | null;
  isOverdue: boolean;
  // Durum geçmişinden: işe ilk başlanan ve kapanılan (tamamlandı/iptal) an; liste uç noktası doldurur
  startedAt: string | null;
  finishedAt: string | null;
};

export type MapWorkOrder = Pick<WorkOrder, 'id' | 'code' | 'title' | 'status' | 'priority' | 'isOverdue'> & {
  location: WorkOrderLocation;
  teamId: number | null;
  teamName: string | null;
};

export type WorkOrdersMapFilters = {
  status: WorkOrderStatus[];
  priority?: WorkOrderPriority;
  teamId?: number;
  overdue: boolean;
};

export type WorkOrdersMapResponse = {
  items: MapWorkOrder[];
  truncated: boolean;
};

// Detay: ekip yerine teamId gelir
export type WorkOrderRecord = Omit<WorkOrder, 'team' | 'isOverdue' | 'startedAt' | 'finishedAt'> & {
  teamId: number | null;
  overdueNotifiedAt: string | null;
  createdById: number;
};

export type WorkOrderDetail = WorkOrderRecord & {
  zone: { teamId: number; teamName: string } | null;
};

export type ListWorkOrdersParams = {
  page?: number;
  limit?: number;
  search?: string;
  status?: WorkOrderStatus[];
  priority?: WorkOrderPriority | WorkOrderPriority[];
  teamId?: number | number[];
  overdue?: boolean;
  dueOn?: string;
  completedOn?: string;
  sortBy?: 'createdAt' | 'dueAt' | 'priority';
  sortOrder?: 'asc' | 'desc';
};

export type CreateWorkOrderPayload = {
  title: string;
  description?: string;
  priority?: WorkOrderPriority;
  teamId?: number;
  dueAt: string;
  location?: WorkOrderLocation | null;
  address?: string | null;
};

export type UpdateWorkOrderPayload = {
  locationReason?: string;
  version: number;
  title?: string;
  description?: string;
  priority?: WorkOrderPriority;
  dueAt?: string;
  location?: WorkOrderLocation | null;
  address?: string | null;
};

export type ChangeStatusPayload = {
  version: number;
  status: WorkOrderStatus;
  teamId?: number;
  reason?: string;
};

export type WorkOrderHistoryItem = {
  id: number;
  workOrderId: number;
  fromStatus: WorkOrderStatus | null;
  toStatus: WorkOrderStatus;
  teamId: number | null;
  reason: string | null;
  changedById: number;
  changedByUsername: string;
  changedAt: string;
};

export type ScoreCriterion = 'capacityHours' | 'openWorkOrders' | 'overdueWorkOrders';

export type TeamSuggestions = {
  workOrderId: number;
  priority: WorkOrderPriority;
  window: { from: string; to: string };
  suggestions: {
    teamId: number;
    teamName: string;
    totalScore: number;
    breakdown: { criterion: ScoreCriterion; value: number; weight: number; points: number }[];
  }[];
  excluded: { teamId: number; teamName: string; reason: string }[];
};

export type WorkOrderComment = {
  id: number;
  workOrderId: number;
  authorId: number;
  authorName: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
};

export type WorkOrderAttachment = {
  id: number;
  workOrderId: number;
  uploadedById: number;
  originalName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  sizeBytes: number;
  createdAt: string;
};
