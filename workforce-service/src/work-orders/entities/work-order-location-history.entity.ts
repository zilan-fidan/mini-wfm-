import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { Coordinates } from '../../common/geo/point.transformer';

@Entity({ schema: 'workforce', name: 'work_order_location_history' })
export class WorkOrderLocationHistory {
  @PrimaryGeneratedColumn('identity', { type: 'bigint' })
  id: string;

  @Column('integer')
  workOrderId: number;

  @Column('integer')
  changedById: number;

  @Column('varchar', { length: 500, nullable: true })
  reason: string | null;

  @Column('jsonb', { nullable: true })
  previousLocation: Coordinates | null;

  @Column('jsonb', { nullable: true })
  newLocation: Coordinates | null;

  @Column('varchar', { length: 300, nullable: true })
  previousAddress: string | null;

  @Column('varchar', { length: 300, nullable: true })
  newAddress: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
