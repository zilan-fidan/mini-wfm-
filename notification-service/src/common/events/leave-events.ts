import { InvalidEventError } from './work-order-events';

export type LeaveNotificationEvent = {
  eventType: 'leaveRequested' | 'leaveDecided' | 'leaveExpired';
  eventId: string;
  leaveId: number;
  recipientAccountIds: number[];
  body: string;
};

export function parseLeaveEvent(data: unknown, eventType: LeaveNotificationEvent['eventType']): LeaveNotificationEvent {
  const event = data as Partial<LeaveNotificationEvent> | null;
  if (!event || event.eventType !== eventType
    || typeof event.eventId !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event.eventId)
    || !isId(event.leaveId) || !Array.isArray(event.recipientAccountIds)
    || !event.recipientAccountIds.every(isId) || typeof event.body !== 'string' || !event.body.trim()) {
    throw new InvalidEventError(`${eventType}: geçersiz izin olayı`);
  }
  return event as LeaveNotificationEvent;
}

function isId(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;
}
