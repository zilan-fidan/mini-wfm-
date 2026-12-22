import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

export const vehicleTypes = ['PICKUP_4X4', 'BUCKET_TRUCK', 'VAN', 'CAR', 'TRUCK'] as const;
export const vehicleStatuses = ['IN_SERVICE', 'MAINTENANCE', 'OUT_OF_SERVICE'] as const;

// Kısıt adları migration ile aynıdır; servis 409 mesajlarını bu adlara göre seçer
@Entity({ schema: 'workforce', name: 'vehicle' })
@Unique('uq_vehicle_plate', ['plate'])
@Unique('uq_vehicle_warehouse', ['warehouseId'])
export class Vehicle {
  @PrimaryGeneratedColumn()
  id: number;

  // Boşluksuz ve büyük harfle saklanır: 06GBL363
  @Column('varchar', { length: 12 })
  plate: string;

  @Column('varchar', { length: 100 })
  name: string;

  @Column({ type: 'enum', enumName: 'vehicle_type', enum: [...vehicleTypes] })
  type: typeof vehicleTypes[number];

  @Column({ type: 'enum', enumName: 'vehicle_status', enum: [...vehicleStatuses], default: 'IN_SERVICE' })
  status: typeof vehicleStatuses[number];

  @Column('int', { nullable: true })
  odometerKm: number | null;

  @Column('varchar', { length: 100, nullable: true })
  trackingDeviceId: string | null;

  @Column('varchar', { length: 200, nullable: true })
  contractor: string | null;

  @Column('int', { nullable: true })
  teamId: number | null;

  @Column('int', { nullable: true })
  warehouseId: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
