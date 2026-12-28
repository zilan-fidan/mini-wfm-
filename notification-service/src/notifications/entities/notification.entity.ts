import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

export enum NotificationType {
  LEAVE_REQUESTED = 'LEAVE_REQUESTED',
  LEAVE_EXPIRED = 'LEAVE_EXPIRED',
  LEAVE_DECIDED = 'LEAVE_DECIDED',
  WORK_ORDER_ASSIGNED = 'WORK_ORDER_ASSIGNED',
  WORK_ORDER_OVERDUE = 'WORK_ORDER_OVERDUE',
  WORK_ORDER_COMMENTED = 'WORK_ORDER_COMMENTED',
  WORK_ORDER_LOCATION_CHANGED = 'WORK_ORDER_LOCATION_CHANGED',
}

// Bir olay birden çok personele bildirim üretir (ekibin her aktif üyesi).
// eventId bu yüzden personel başına tekildir: aynı olay aynı personele ikinci kez yazılamaz (P8).
@Entity({ schema: 'notification', name: 'notification' })
@Unique('UQ_notification_event_user', ['eventId', 'workforceUserId'])
@Unique('UQ_notification_event_account', ['eventId', 'accountId'])
@Check('CHK_notification_recipient', '("account_id" IS NULL) <> ("workforce_user_id" IS NULL)')
@Index('IDX_notification_account_read', ['accountId', 'readAt'])
@Index('IDX_notification_user_created', ['workforceUserId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'uuid' })
  eventId: string;

  @Column({ type: 'varchar', length: 50 })
  type: NotificationType;

  // workforce şemasındaki personel; servisler arası FK yok, her servis kendi verisinin sahibi
  @Column({ type: 'int', nullable: true })
  workforceUserId: number | null;

  @Column({ type: 'int', nullable: true })
  accountId: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  entityType: 'WORK_ORDER' | 'LEAVE_REQUEST' | null;

  @Column({ type: 'int', nullable: true })
  entityId: number | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  body: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
