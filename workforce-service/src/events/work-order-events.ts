export const WORK_ORDER_STATUS_CHANGED = 'workOrderStatusChanged';
export const WORK_ORDER_ASSIGNED = 'workOrderAssigned';
export const WORK_ORDER_OVERDUE = 'workOrderOverdue';
export const WORK_ORDER_COMMENTED = 'workOrderCommented';
export const WORK_ORDER_LOCATION_CHANGED = 'workOrderLocationChanged';

// her olay benzersiz eventId taşır; tüketici aynı eventId'yi ikinci kez işlemez.
// Olay, tüketicinin işini yapması için gereken bilgiyi kendisi taşır; tüketici geri sormaz.
interface EventEnvelope {
  recipientAccountIds?: number[];
  eventId: string;
  eventVersion: 1;
  // Değişikliğin yapıldığı an (yayın anı değil)
  occurredAt: string;
  // Olayı tetikleyen HTTP isteğinin correlation id'si
  correlationId: string | null;
}

export interface WorkOrderSnapshot {
  id: number;
  code: string;
  title: string;
  version: number;
}

export interface WorkOrderStatusChangedEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_STATUS_CHANGED;
  workOrder: WorkOrderSnapshot;
  fromStatus: string;
  toStatus: string;
  teamId: number | null;
  reason: string | null;
  changedById: number;
}

export interface WorkOrderAssignedEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_ASSIGNED;
  workOrder: WorkOrderSnapshot & { priority: string; dueAt: string };
  team: { id: number; name: string };
  // Atama anındaki aktif üyeler (aynı transaction içinde okunur)
  members: { id: number; firstname: string; lastname: string }[];
  assignedById: number;
}

// Zamanlanmış kontrol, süresi geçmiş ve kapanmamış her iş emri için bir kez yayınlar
export interface WorkOrderOverdueEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_OVERDUE;
  workOrder: WorkOrderSnapshot & { priority: string; dueAt: string; status: string };
  // Ekipsiz (OPEN) iş emri de gecikebilir; o zaman team null, members boş
  team: { id: number; name: string } | null;
  // Kontrol anındaki aktif üyeler
  members: { id: number; firstname: string; lastname: string }[];
}

export interface WorkOrderCommentedEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_COMMENTED;
  workOrder: WorkOrderSnapshot;
  commentId: number;
  authorId: number;
  authorName: string;
  creatorAccountId: number;
}

export const WORK_ORDER_MATERIALS_CHANGED = 'workOrderMaterialsChanged';

export interface WorkOrderMaterialsChangedEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_MATERIALS_CHANGED;
  workOrder: WorkOrderSnapshot;
  reason: 'PLAN_UPDATED' | 'CLOSED';
  status: string;
  materials?: { materialId: number; quantity: number }[];
}

export interface WorkOrderLocationChangedEvent extends EventEnvelope {
  eventType: typeof WORK_ORDER_LOCATION_CHANGED;
  workOrder: WorkOrderSnapshot;
  memberIds: number[];
}

export type WorkOrderEvent =
  | WorkOrderLocationChangedEvent
  | WorkOrderStatusChangedEvent
  | WorkOrderAssignedEvent
  | WorkOrderOverdueEvent
  | WorkOrderCommentedEvent
  | WorkOrderMaterialsChangedEvent;

// Servis transaction içinde olayın içeriğini hazırlar; kimlik ve correlation id'yi outbox kaydı ekler
type Draft<T> = T extends unknown ? Omit<T, 'eventId' | 'eventVersion' | 'correlationId'> : never;
export type WorkOrderEventDraft = Draft<WorkOrderEvent>;
