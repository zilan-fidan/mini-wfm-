import {Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne,PrimaryGeneratedColumn, UpdateDateColumn,} from 'typeorm';
import { Account } from '../../account/entities/account.entity';
import { WorkOrder } from './work-order.entity';

@Entity({ schema: 'workforce', name: 'work_order_comment' })
@Index('IDX_work_order_comment_order_created_id', ['workOrderId', 'createdAt', 'id'])
@Check('CHK_work_order_comment_body_length', 'char_length("body") BETWEEN 1 AND 2000')
export class WorkOrderComment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'work_order_id', type: 'int' })
  workOrderId: number;

  @ManyToOne(() => WorkOrder, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'work_order_id' })
  workOrder: WorkOrder;

  @Column({ name: 'author_id', type: 'int' })
  authorId: number;

  @ManyToOne(() => Account, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author: Account;

  @Column({ type: 'text' })
  body: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
