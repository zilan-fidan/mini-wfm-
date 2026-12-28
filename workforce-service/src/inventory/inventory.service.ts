import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, MoreThan, type EntityTarget } from 'typeorm';
import { Team } from '../teams/entities/team.entity';
import { WorkOrderMaterial } from '../work-orders/materials/work-order-material.entity';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement, Warehouse, WarehouseLink } from './inventory.entity';

type WarehouseInput = Omit<Warehouse, 'id'>;
type MaterialInput = Omit<Material, 'id'>;

export function inventoryTable(manager: EntityManager, entity: EntityTarget<Material | MaterialComponent>): string {
  const { schema, tableName } = manager.getRepository(entity).metadata;
  const { driver } = manager.connection;
  return [schema, tableName].filter((part): part is string => !!part).map((part) => driver.escape(part)).join('.');
}

export function lockMaterialCatalog(manager: EntityManager, mode: 'SHARE' | 'SHARE ROW EXCLUSIVE' = 'SHARE ROW EXCLUSIVE') {
  return manager.query(`LOCK TABLE ${inventoryTable(manager, MaterialComponent)} IN ${mode} MODE`);
}

@Injectable()
export class InventoryService {
  constructor(private readonly db: DataSource) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>) {
    return this.db.transaction('READ COMMITTED', work);
  }

  lockCatalog(manager: EntityManager) {
    return lockMaterialCatalog(manager);
  }

  listWarehouses() {
    return this.db.manager.find(Warehouse, { order: { code: 'ASC' } });
  }

  warehouse(id: number, manager?: EntityManager) {
    return (manager ?? this.db.manager).findOne(Warehouse, {
      where: { id }, ...(manager && { lock: { mode: 'pessimistic_write' } }),
    });
  }

  teamExists(manager: EntityManager, id: number) {
    return manager.existsBy(Team, { id });
  }

  saveWarehouse(manager: EntityManager, input: WarehouseInput, id?: number) {
    return manager.save(manager.create(Warehouse, { ...input, id }));
  }

  deleteWarehouse(id: number) {
    return this.db.manager.delete(Warehouse, id);
  }

  listLinks(fromWarehouseId: number) {
    return this.db.manager.find(WarehouseLink, { where: { fromWarehouseId }, order: { toWarehouseId: 'ASC' } });
  }

  link(fromWarehouseId: number, toWarehouseId: number) {
    return this.db.manager.findOneBy(WarehouseLink, { fromWarehouseId, toWarehouseId });
  }

  async insertLink(link: WarehouseLink) {
    await this.db.manager.insert(WarehouseLink, link);
    return link;
  }

  updateLink(fromWarehouseId: number, toWarehouseId: number, transferHours: number) {
    return this.db.manager.update(WarehouseLink, { fromWarehouseId, toWarehouseId }, { transferHours });
  }

  deleteLink(fromWarehouseId: number, toWarehouseId: number) {
    return this.db.manager.delete(WarehouseLink, { fromWarehouseId, toWarehouseId });
  }

  listMaterials() {
    return this.db.manager.find(Material, { order: { code: 'ASC' } });
  }

  material(id: number, manager = this.db.manager) {
    return manager.findOneBy(Material, { id });
  }

  lockMaterial(manager: EntityManager, id: number) {
    return manager.findOne(Material, { where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  materialsByIds(manager: EntityManager, ids: number[]) {
    return manager.findBy(Material, { id: In(ids) });
  }

  saveMaterial(input: MaterialInput, manager = this.db.manager, id?: number) {
    return manager.save(manager.create(Material, { ...input, id }));
  }

  deleteMaterial(manager: EntityManager, id: number) {
    return manager.delete(Material, id);
  }

  hasStock(manager: EntityManager, materialId: number) {
    return manager.existsBy(StockBalance, { materialId, quantity: MoreThan(0) });
  }

  hasStockRecord(manager: EntityManager, materialId: number) {
    return manager.existsBy(StockBalance, { materialId });
  }

  hasStockHistory(manager: EntityManager, materialId: number) {
    return manager.existsBy(StockMovement, { materialId });
  }

  isPlannedForWorkOrder(manager: EntityManager, materialId: number) {
    return manager.existsBy(WorkOrderMaterial, { materialId });
  }

  isUsedInKit(manager: EntityManager, id: number) {
    return manager.existsBy(MaterialComponent, { componentId: id });
  }

  hasKitComponents(manager: EntityManager, id: number) {
    return manager.existsBy(MaterialComponent, { kitId: id });
  }

  hasFractionalUsage(manager: EntityManager, id: number) {
    return manager.createQueryBuilder(MaterialComponent, 'component')
      .where('component.componentId = :id', { id })
      .andWhere('component.quantity <> trunc(component.quantity)')
      .getExists();
  }

  listComponents(kitId: number) {
    return this.db.manager.find(MaterialComponent, { where: { kitId }, order: { componentId: 'ASC' } });
  }

  async hasCycle(manager: EntityManager, kitId: number, componentIds: number[]): Promise<boolean> {
    const [result] = await manager.query(`
      WITH RECURSIVE descendants(id) AS (
        SELECT unnest($2::int[])
        UNION
        SELECT component.component_id
        FROM ${inventoryTable(manager, MaterialComponent)} AS component
        JOIN descendants ON descendants.id = component.kit_id
        WHERE descendants.id <> $1
      )
      SELECT EXISTS (SELECT 1 FROM descendants WHERE id = $1) AS cycle
    `, [kitId, componentIds]);
    return result.cycle;
  }

  async replaceComponents(manager: EntityManager, kitId: number, entries: Omit<MaterialComponent, 'kitId'>[]) {
    await manager.delete(MaterialComponent, { kitId });
    const rows = entries.map((entry) => ({ ...entry, kitId }));
    if (rows.length) await manager.insert(MaterialComponent, rows);
    return rows;
  }

  listSubstitutes(materialId: number) {
    return this.db.manager.find(MaterialSubstitute, { where: { materialId }, order: { substituteId: 'ASC' } });
  }

  async replaceSubstitutes(manager: EntityManager, materialId: number, ids: number[]) {
    await manager.delete(MaterialSubstitute, { materialId });
    const rows = ids.map((substituteId) => ({ materialId, substituteId }));
    if (rows.length) await manager.insert(MaterialSubstitute, rows);
    return rows;
  }
}
