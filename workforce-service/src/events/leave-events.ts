export type LeaveEventDraft = {
  eventType: 'leaveRequested' | 'leaveDecided' | 'leaveExpired';
  occurredAt: string;
  leaveId: number;
  recipientAccountIds: number[];
  body: string;
};

export type LeaveEvent = LeaveEventDraft & {
  eventId: string;
  eventVersion: 1;
  correlationId: string | null;
};
