import type { StockChangedEvent } from './stock-events';
import type { LeaveEvent } from './leave-events';
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { WorkOrderEvent } from './work-order-events';

@Entity({ schema: 'workforce', name: 'work_order_outbox' })
@Index('idx_work_order_outbox_ready', ['availableAt', 'id'])
export class OutboxEvent {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'jsonb' })
  payload: WorkOrderEvent | LeaveEvent | StockChangedEvent;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  availableAt: Date;
}
