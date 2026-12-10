import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Account } from '../../account/entities/account.entity';
import { WorkOrder } from './work-order.entity';

export const ATTACHMENT_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type AttachmentMimeType = typeof ATTACHMENT_MIME_TYPES[number];

@Entity({ schema: 'workforce', name: 'work_order_attachment' })
@Index('IDX_work_order_attachment_order_id', ['workOrderId', 'id'])
@Check('CHK_work_order_attachment_mime', `"mime_type" IN ('image/jpeg', 'image/png', 'application/pdf')`)
@Check('CHK_work_order_attachment_size', '"size_bytes" BETWEEN 1 AND 5242880')
export class WorkOrderAttachment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'work_order_id', type: 'int' })
  workOrderId: number;

  @ManyToOne(() => WorkOrder, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work_order_id' })
  workOrder: WorkOrder;

  @Column({ name: 'uploaded_by_id', type: 'int' })
  uploadedById: number;

  @ManyToOne(() => Account, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'uploaded_by_id' })
  uploadedBy: Account;

  @Column({ name: 'original_name', type: 'varchar', length: 255 })
  originalName: string;

  @Column({ name: 'stored_name', type: 'uuid', unique: true })
  storedName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 50 })
  mimeType: AttachmentMimeType;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
