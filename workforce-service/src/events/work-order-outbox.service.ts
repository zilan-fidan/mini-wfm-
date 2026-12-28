import type { StockChangedDraft } from './stock-events';
import type { LeaveEventDraft } from './leave-events';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, Raw } from 'typeorm';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from './outbox-event.entity';
import type { WorkOrderEventDraft } from './work-order-events';
import { WorkOrderEventsPublisher } from './work-order-events.publisher';

const POLL_INTERVAL_MS = 1000;
const RETRY_DELAY_MS = 5000;
const BATCH_SIZE = 50;

@Injectable()
export class WorkOrderOutbox {
  private readonly logger = new Logger(WorkOrderOutbox.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly correlationContext: CorrelationContextService,
    private readonly publisher: WorkOrderEventsPublisher,
  ) {}

  async enqueue(
    manager: EntityManager,
    entries: { draft: WorkOrderEventDraft | LeaveEventDraft | StockChangedDraft; eventId?: string }[],
  ): Promise<void> {
    if (!entries.length) return;
    const correlationId = this.correlationContext.getCorrelationId() ?? null;
    await manager.insert(OutboxEvent, entries.map(({ draft, eventId }) => ({
      payload: { ...draft, eventId: eventId ?? randomUUID(), eventVersion: 1 as const, correlationId },
    })));
  }

  @Interval(POLL_INTERVAL_MS)
  async flush(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      for (let index = 0; index < BATCH_SIZE; index += 1) {
        if (!(await this.publishNext())) break;
      }
    } catch (error) {
      this.logger.error('Outbox yayın döngüsü başarısız', error);
    } finally {
      this.running = false;
    }
  }

  private publishNext(): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const entry = await manager.findOne(OutboxEvent, {
        where: { availableAt: Raw((column) => `${column} <= now()`) },
        order: { availableAt: 'ASC', id: 'ASC' },
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
      });
      if (!entry) return false;

      if (await this.publisher.publishOne(entry.payload)) {
        await manager.delete(OutboxEvent, entry.id);
        return true;
      }

      await manager.update(OutboxEvent, entry.id, { availableAt: new Date(Date.now() + RETRY_DELAY_MS) });
      return false;
    });
  }
}
