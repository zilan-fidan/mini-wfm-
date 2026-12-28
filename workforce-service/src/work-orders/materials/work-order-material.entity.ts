import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ schema: 'workforce', name: 'work_order_material' })
export class WorkOrderMaterial {
  @PrimaryColumn('int')
  workOrderId: number;

  @PrimaryColumn('int')
  materialId: number;

  @Column('numeric', { transformer: { to: (value: number) => value, from: (value: string) => Number(value) } })
  quantity: number;
}
