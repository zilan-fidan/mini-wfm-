import type { StockChangedEvent } from './stock-events';
import type { LeaveEvent } from './leave-events';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy, RmqRecordBuilder } from '@nestjs/microservices';
import { lastValueFrom, timeout } from 'rxjs';
import { EVENT_PUBLISH_TIMEOUT_MS, NOTIFICATION_EVENTS_CLIENT } from './events.constants';
import type { WorkOrderEvent } from './work-order-events';

// amqp-connection-manager bağlantı hatasını Error yerine { err, url } nesnesi olarak verebilir
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    // Node localhost'u hem ::1 hem 127.0.0.1 ile dener; ikisi de reddedilince mesajı boş AggregateError gelir
    const nested = (error as Error & { errors?: unknown[] }).errors;
    if (!error.message && Array.isArray(nested) && nested.length) return nested.map(describeError).join('; ');
    return error.message || (error as Error & { code?: string }).code || error.name;
  }
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null) {
    const { err, message, code } = error as { err?: unknown; message?: unknown; code?: unknown };
    if (err !== undefined) return describeError(err);
    if (typeof message === 'string') return message;
    if (typeof code === 'string') return code;
    try {
      return JSON.stringify(error).slice(0, 300);
    } catch {
      return 'bilinmeyen hata';
    }
  }
  return String(error);
}

@Injectable()
export class WorkOrderEventsPublisher {
  private readonly logger = new Logger(WorkOrderEventsPublisher.name);

  constructor(
    @Inject(NOTIFICATION_EVENTS_CLIENT) private readonly client: ClientProxy,
    @Inject(EVENT_PUBLISH_TIMEOUT_MS) private readonly publishTimeoutMs: number,
  ) {}

  async publishOne(event: WorkOrderEvent | LeaveEvent | StockChangedEvent): Promise<boolean> {
    const subject = 'workOrder' in event
      ? `workOrderId=${event.workOrder.id}`
      : 'leaveId' in event ? `leaveId=${event.leaveId}`
        : `warehouseId=${event.warehouseId} materialId=${event.materialId} version=${event.version}`;
    const label =
      `${event.eventType} eventId=${event.eventId} ` +
      `correlationId=${event.correlationId ?? '-'} ${subject}`;

    try {
      const options = {
        messageId: event.eventId,
        timeout: this.publishTimeoutMs,
        // Kuyruk durable + mesaj persistent: broker yeniden başlasa da bekleyen olay kaybolmaz
        persistent: true,
        contentType: 'application/json',
        timestamp: Date.parse(event.occurredAt),
        ...(event.correlationId ? { correlationId: event.correlationId } : {}),
      };
      const record = new RmqRecordBuilder(event).setOptions(options).build();

      // Broker kapalıyken bağlantı denemesi ya da onay beklemesi uzarsa süre sınırı keser
      await lastValueFrom(
        this.client.emit(event.eventType, record).pipe(timeout(this.publishTimeoutMs)),
        { defaultValue: undefined },
      );

      this.logger.log(`${label} yayınlandı`);
      return true;
    } catch (error) {
      const reason = describeError(error);
      this.logger.error(`${label} yayınlanamadı, outbox üzerinden tekrar denenecek: ${reason}`);
      return false;
    }
  }
}
