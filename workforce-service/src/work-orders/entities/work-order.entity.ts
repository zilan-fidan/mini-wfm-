import { type Coordinates, pointTransformer } from '../../common/geo/point.transformer';
import {Entity,PrimaryGeneratedColumn,Column, ManyToOne,JoinColumn, CreateDateColumn,UpdateDateColumn,Index, VersionColumn,} from 'typeorm';
import { Team } from '../../teams/entities/team.entity';
import { Account } from '../../account/entities/account.entity';
import { WorkOrderPriority } from '../enums/work-order-priority.enum';
import { WorkOrderStatus } from '../enums/work-order-status.enum';

@Entity({ schema: 'workforce', name: 'work_order' })
export class WorkOrder {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('UQ_work_order_code', { unique: true })
  @Column({ 
  type: 'varchar',
  length: 20,
  default: () => 'workforce.generate_work_order_code()',
  })
  code: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({
    type: 'enum',
    enum: WorkOrderPriority,
    enumName: 'work_order_priority_enum',
    default: WorkOrderPriority.MEDIUM,
  })
  priority: WorkOrderPriority;

  @Column({
    type: 'enum',
    enum: WorkOrderStatus,
    enumName: 'work_order_status_enum',
    default: WorkOrderStatus.OPEN,
  })
  status: WorkOrderStatus;

  @Column({
    name: 'team_id',
    type: 'int',
    nullable: true,
  })
  teamId: number | null;

  // RESTRICT: iş emri olan ekip silinemez; geçmiş iş emirlerinin ekip bilgisi korunur
  @ManyToOne(() => Team, {
   nullable: true,
   onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'team_id' })
   team: Team | null;

  @Column({
    name: 'due_at',
    type: 'timestamptz',
  })
  dueAt: Date;

  @Index('work_order_location_gist', { spatial: true })
  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  location: Coordinates | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address: string | null;

  // workOrderOverdue olayının yayınlandığı an; NULL = henüz yayınlanmadı.
  // dueAt ileri bir tarihe alınınca sıfırlanır, böylece yeni süre de geçerse tekrar bildirilir.
  @Column({
    name: 'overdue_notified_at',
    type: 'timestamptz',
    nullable: true,
  })
  overdueNotifiedAt: Date | null;

    // Optimistic locking: her güncellemede TypeORM otomatik olarak 1 artırır
  @VersionColumn({
    type: 'int',
    default: 1,
  })
  version: number;


  @Column({
    name: 'created_by_id',
    type: 'int',
  })
  createdById: number;

  @ManyToOne(() => Account, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: Account;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
  })
  updatedAt: Date;
}
