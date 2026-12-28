import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { WorkOrderOutbox } from '../../events/work-order-outbox.service';
import { WORK_ORDER_MATERIALS_CHANGED } from '../../events/work-order-events';
import type { KitComponent } from '../../inventory/calc/explode-kit';
import { Material, MaterialComponent, Warehouse } from '../../inventory/inventory.entity';
import { inventoryTable, lockMaterialCatalog } from '../../inventory/inventory.service';
import { WorkOrder } from '../entities/work-order.entity';
import { WorkOrderMaterial } from './work-order-material.entity';

export type MaterialLine = Omit<WorkOrderMaterial, 'workOrderId'>;
type TreeRow = { id: number; code: string; unit: Material['unit']; isKit: boolean; componentId: number | null; quantity: string | null };

@Injectable()
export class WorkOrderMaterialsService {
  constructor(private readonly db: DataSource, private readonly outbox: WorkOrderOutbox) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.db.transaction('READ COMMITTED', work);
  }

  order(id: number, manager = this.db.manager, lock = false) {
    return manager.findOne(WorkOrder, {
      select: { id: true, code: true, title: true, version: true, status: true, teamId: true },
      where: { id }, ...(lock && { lock: { mode: 'pessimistic_write' } }),
    });
  }

  list(workOrderId: number, manager = this.db.manager) {
    return manager.find(WorkOrderMaterial, { where: { workOrderId }, order: { materialId: 'ASC' } });
  }

  lockCatalog(manager: EntityManager) {
    return lockMaterialCatalog(manager, 'SHARE');
  }

  materials(manager: EntityManager, ids: number[]) {
    return manager.findBy(Material, { id: In(ids) });
  }

  vehicle(manager: EntityManager, teamId: number) {
    return manager.findOne(Warehouse, {
      where: { teamId, type: 'VEHICLE', active: true }, lock: { mode: 'pessimistic_read' },
    });
  }

  async readTree(manager: EntityManager, rootId: number) {
    const components = inventoryTable(manager, MaterialComponent);
    const materials = inventoryTable(manager, Material);
    const rows: TreeRow[] = await manager.query(`
      WITH RECURSIVE reachable(id) AS (
        SELECT $1::integer
        UNION
        SELECT edge.component_id FROM ${components} edge
        JOIN reachable ON reachable.id = edge.kit_id
      )
      SELECT material.id, material.code, material.unit, material.is_kit AS "isKit",
        edge.component_id AS "componentId", edge.quantity
      FROM reachable
      JOIN ${materials} material ON material.id = reachable.id
      LEFT JOIN ${components} edge ON edge.kit_id = reachable.id
      ORDER BY material.id, edge.component_id
    `, [rootId]);
    const byId = new Map<number, Pick<Material, 'id' | 'code' | 'unit' | 'isKit'>>();
    const componentsByKit = new Map<number, KitComponent[]>();
    for (const row of rows) {
      const { id, code, unit, isKit, componentId, quantity } = row;
      byId.set(id, { id, code, unit, isKit });
      if (!isKit) continue;
      const edges = componentsByKit.get(id) ?? [];
      if (componentId !== null) edges.push({ componentId, quantity: Number(quantity) });
      componentsByKit.set(id, edges);
    }
    return { byId, componentsByKit };
  }

  async replace(manager: EntityManager, workOrderId: number, lines: readonly MaterialLine[]) {
    await manager.delete(WorkOrderMaterial, { workOrderId });
    const rows = lines.map(({ materialId, quantity }) => ({ workOrderId, materialId, quantity }));
    if (rows.length) await manager.insert(WorkOrderMaterial, rows);
    return rows;
  }

  enqueuePlan(manager: EntityManager, { id, code, title, version, status }: WorkOrder, materials: MaterialLine[]) {
    return this.outbox.enqueue(manager, [{
      draft: {
        eventType: WORK_ORDER_MATERIALS_CHANGED, occurredAt: new Date().toISOString(),
        workOrder: { id, code, title, version }, reason: 'PLAN_UPDATED', status, materials,
      },
    }]);
  }
}
