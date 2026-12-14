import { Column, CreateDateColumn, Entity, PrimaryColumn, PrimaryGeneratedColumn, type ValueTransformer } from 'typeorm';
import { pointTransformer, type Coordinates } from '../common/geo/point.transformer';

export const warehouseTypes = ['CENTRAL', 'REGIONAL', 'VEHICLE'] as const;
export const materialUnits = ['PIECE', 'METER', 'KG'] as const;

const numeric: ValueTransformer = { to: (value: number) => value, from: (value: string) => Number(value) };

@Entity({ schema: 'workforce', name: 'warehouse' })
export class Warehouse {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('varchar', { length: 50 })
  code: string;

  @Column('varchar', { length: 200 })
  name: string;

  @Column({ type: 'enum', enumName: 'warehouse_type', enum: [...warehouseTypes] })
  type: typeof warehouseTypes[number];

  @Column({ type: 'geography', spatialFeatureType: 'Point', srid: 4326, transformer: pointTransformer, nullable: true })
  location: Coordinates | null;

  @Column('int', { nullable: true })
  teamId: number | null;

  @Column('boolean', { default: true })
  active: boolean;
}

@Entity({ schema: 'workforce', name: 'warehouse_link' })
export class WarehouseLink {
  @PrimaryColumn('int')
  fromWarehouseId: number;

  @PrimaryColumn('int')
  toWarehouseId: number;

  @Column('numeric', { transformer: numeric })
  transferHours: number;
}

@Entity({ schema: 'workforce', name: 'material' })
export class Material {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('varchar', { length: 50 })
  code: string;

  @Column('varchar', { length: 200 })
  name: string;

  @Column({ type: 'enum', enumName: 'material_unit', enum: [...materialUnits] })
  unit: typeof materialUnits[number];

  @Column('boolean', { default: false })
  isKit: boolean;

  @Column('boolean', { default: true })
  active: boolean;
}

@Entity({ schema: 'workforce', name: 'material_component' })
export class MaterialComponent {
  @PrimaryColumn('int')
  kitId: number;

  @PrimaryColumn('int')
  componentId: number;

  @Column('numeric', { transformer: numeric })
  quantity: number;
}

@Entity({ schema: 'workforce', name: 'material_substitute' })
export class MaterialSubstitute {
  @PrimaryColumn('int')
  materialId: number;

  @PrimaryColumn('int')
  substituteId: number;
}

@Entity({ schema: 'workforce', name: 'stock' })
export class StockBalance {
  @PrimaryColumn('int')
  warehouseId: number;

  @PrimaryColumn('int')
  materialId: number;

  @Column('numeric', { transformer: numeric })
  quantity: number;

  @Column('int', { default: 1 })
  version: number;
}

export const stockMovementTypes = ['IN', 'OUT', 'TRANSFER', 'CONSUME'] as const;

@Entity({ schema: 'workforce', name: 'stock_movement' })
export class StockMovement {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'enum', enumName: 'stock_movement_type', enum: [...stockMovementTypes] })
  type: typeof stockMovementTypes[number];

  @Column('int')
  materialId: number;

  @Column('int', { nullable: true })
  fromWarehouseId: number | null;

  @Column('int', { nullable: true })
  toWarehouseId: number | null;

  @Column('numeric', { transformer: numeric })
  quantity: number;

  @Column('int', { nullable: true })
  workOrderId: number | null;

  @Column('int', { nullable: true })
  actorId: number | null;

  @Column('varchar', { length: 500, nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
