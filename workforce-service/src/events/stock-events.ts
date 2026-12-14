export type StockChangedDraft = {
  eventType: 'stockChanged';
  occurredAt: string;
  warehouseId: number;
  materialId: number;
  quantity: number;
  version: number;
};

export type StockChangedEvent = StockChangedDraft & {
  eventId: string;
  eventVersion: 1;
  correlationId: string | null;
};
