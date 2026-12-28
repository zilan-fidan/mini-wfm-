import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import type { StockChangedDraft } from '../../events/stock-events';
import { WorkOrderOutbox } from '../../events/work-order-outbox.service';
import { Material, StockBalance, StockMovement, Warehouse } from '../inventory.entity';

export const MAX_STOCK_QUANTITY = 1_000_000_000;

type Balance = { quantity: number; version: number };
type NewMovement = Omit<StockMovement, 'id' | 'createdAt'>;
export type MovementFilters = {
  warehouseId?: number; materialId?: number; workOrderId?: number; type?: StockMovement['type']; from?: string; to?: string;
  page?: number; limit?: number;
};

@Injectable()
export class StockService {
  constructor(private readonly db: DataSource, private readonly outbox: WorkOrderOutbox) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>) {
    return this.db.transaction('READ COMMITTED', work);
  }

  material(manager: EntityManager, id: number) {
    return manager.findOne(Material, { where: { id }, lock: { mode: 'pessimistic_read' } });
  }

  warehouses(manager: EntityManager, ids: number[]) {
    return manager.find(Warehouse, {
      where: { id: In(ids) }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_read' },
    });
  }

  warehouseExists(id: number) {
    return this.db.manager.existsBy(Warehouse, { id });
  }

  async decrease(manager: EntityManager, warehouseId: number, materialId: number, quantity: number): Promise<Balance | null> {
    const result = await manager.createQueryBuilder().update(StockBalance)
      .set({ quantity: () => 'quantity - :quantity', version: () => 'version + 1' })
      .where({ warehouseId, materialId })
      .andWhere('quantity >= :quantity', { quantity })
      .returning(['quantity', 'version']).execute();
    const row = result.raw[0] as { quantity: string; version: number } | undefined;
    return row ? { quantity: Number(row.quantity), version: row.version } : null;
  }

  async increase(manager: EntityManager, warehouseId: number, materialId: number, quantity: number): Promise<Balance | null> {
    const { schema, tableName } = manager.getRepository(StockBalance).metadata;
    const escape = (name: string) => manager.connection.driver.escape(name);
    const target = schema ? `${escape(schema)}.${escape(tableName)}` : escape(tableName);
    const [row]: { quantity: string; version: number }[] = await manager.query(`
      INSERT INTO ${target} AS balance (warehouse_id, material_id, quantity, version)
      VALUES ($1, $2, $3, 1)
      ON CONFLICT (warehouse_id, material_id) DO UPDATE
      SET quantity = balance.quantity + EXCLUDED.quantity, version = balance.version + 1
      WHERE balance.quantity + EXCLUDED.quantity <= $4
      RETURNING quantity, version
    `, [warehouseId, materialId, quantity, MAX_STOCK_QUANTITY]);
    return row ? { quantity: Number(row.quantity), version: row.version } : null;
  }

  balance(manager: EntityManager, warehouseId: number, materialId: number) {
    return manager.findOneBy(StockBalance, { warehouseId, materialId });
  }

  record(manager: EntityManager, movement: NewMovement) {
    return manager.save(manager.create(StockMovement, movement));
  }

  enqueueChanges(manager: EntityManager, changes: StockChangedDraft[]) {
    return this.outbox.enqueue(manager, changes.map((draft) => ({ draft })));
  }

  async list(warehouseId: number, { search, hideZero, page = 1, limit = 20 }: { search?: string; hideZero?: boolean; page?: number; limit?: number }) {
    const query = this.db.getRepository(StockBalance).createQueryBuilder('stock')
      .innerJoin(Material, 'material', 'material.id = stock.materialId')
      .where('stock.warehouseId = :warehouseId', { warehouseId });
    if (hideZero) query.andWhere('stock.quantity > 0');
    if (search?.trim()) {
      const pattern = '%' + search.trim().replace(/[\\%_]/g, '\\$&') + '%';
      query.andWhere('(material.code ILIKE :pattern OR material.name ILIKE :pattern)', { pattern });
    }
    const [rows, total] = await Promise.all([
      query.clone().select('stock.warehouseId', 'warehouseId')
        .addSelect('stock.materialId', 'materialId').addSelect('stock.quantity', 'quantity').addSelect('stock.version', 'version')
        .addSelect('material.code', 'code').addSelect('material.name', 'name').addSelect('material.unit', 'unit')
        .orderBy('material.code', 'ASC').addOrderBy('stock.materialId', 'ASC')
        .offset((page - 1) * limit).limit(limit)
        .getRawMany<Balance & { warehouseId: number; materialId: number; code: string; name: string; unit: Material['unit'] }>(),
      query.getCount(),
    ]);
    return { items: rows.map((row) => ({ ...row, quantity: Number(row.quantity) })), total, page, limit };
  }

  async movements(
    { warehouseId, materialId, workOrderId, type, from, to, page = 1, limit = 20 }: MovementFilters,
    exclusiveEnd: boolean,
  ) {
    const query = this.db.getRepository(StockMovement).createQueryBuilder('movement');
    if (warehouseId !== undefined) {
      query.andWhere('(movement.fromWarehouseId = :warehouseId OR movement.toWarehouseId = :warehouseId)', { warehouseId });
    }
    if (materialId !== undefined) query.andWhere('movement.materialId = :materialId', { materialId });
    if (workOrderId !== undefined) query.andWhere('movement.workOrderId = :workOrderId', { workOrderId });
    if (type !== undefined) query.andWhere('movement.type = :type', { type });
    if (from) query.andWhere('movement.createdAt >= :from', { from });
    if (to) query.andWhere(`movement.createdAt ${exclusiveEnd ? '<' : '<='} :to`, { to });
    const [items, total] = await query.orderBy('movement.createdAt', 'DESC').addOrderBy('movement.id', 'DESC')
      .skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, total, page, limit };
  }
}
