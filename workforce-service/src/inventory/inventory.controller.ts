import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { QueryFailedError } from 'typeorm';
import { Material, Warehouse, materialUnits, warehouseTypes } from './inventory.entity';
import { InventoryService } from './inventory.service';

type WarehouseInput = Omit<Warehouse, 'id'>;
type MaterialInput = Omit<Material, 'id'>;
type ComponentInput = { componentId: number; quantity: number };
type LinkKey = { fromWarehouseId: number; toWarehouseId: number };
type LinkInput = LinkKey & { transferHours: number };

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

function isId(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

function validateIdentity(code: string, name: string) {
  if (typeof code !== 'string' || !code.trim() || code.trim().length > 50 ||
      typeof name !== 'string' || !name.trim() || name.trim().length > 200) {
    fail(400, 'Kod ve ad zorunludur');
  }
}

function validateWarehouse(input: WarehouseInput) {
  validateIdentity(input.code, input.name);
  if (!warehouseTypes.includes(input.type) || typeof input.active !== 'boolean' ||
      (input.teamId !== null && !isId(input.teamId))) {
    fail(400, 'Geçersiz depo bilgisi');
  }
  if (input.type === 'VEHICLE' && input.teamId === null) fail(400, 'Araç deposu için ekip zorunludur');
  if (input.type !== 'VEHICLE' && input.location === null) fail(400, 'Depo konumu zorunludur');
  if (input.location !== null) {
    const { lat, lng } = input.location;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
      fail(400, 'Geçersiz depo konumu');
    }
  }
}

function validateMaterial(input: MaterialInput) {
  validateIdentity(input.code, input.name);
  if (!materialUnits.includes(input.unit) || typeof input.isKit !== 'boolean' || typeof input.active !== 'boolean') {
    fail(400, 'Geçersiz malzeme bilgisi');
  }
}

function validateLink({ fromWarehouseId, toWarehouseId, transferHours }: LinkInput) {
  if (!isId(fromWarehouseId) || !isId(toWarehouseId)) fail(400, 'Geçersiz depo kimliği');
  if (fromWarehouseId === toWarehouseId) fail(400, 'Depo kendisine bağlanamaz');
  if (!Number.isFinite(transferHours) || transferHours < 0.5 || transferHours > 72) {
    fail(400, 'Transfer süresi 0,5–72 saat arasında olmalıdır');
  }
}

async function write<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof QueryFailedError) {
      const { code, constraint } = error.driverError as { code?: string; constraint?: string };
      if (constraint === 'uq_warehouse_vehicle_team') fail(409, 'Bu ekibin zaten bir araç deposu var');
      if (constraint === 'fk_stock_balance_material') fail(409, 'Stoklu malzeme silinemez, pasife alınabilir');
      if (code === '23505') fail(409, 'Bu kod veya bağlantı zaten kayıtlı');
      if (code === '23503') fail(409, 'İlişkili kayıt silinmiş veya kullanımda');
    }
    throw error;
  }
}

@Controller()
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @MessagePattern('inventory.warehouses.list')
  listWarehouses() {
    return this.inventory.listWarehouses();
  }

  @MessagePattern('inventory.warehouses.get')
  async getWarehouse(@Payload() id: number) {
    const warehouse = await this.inventory.warehouse(id);
    if (!warehouse) fail(404, 'Depo bulunamadı');
    return warehouse;
  }

  @MessagePattern('inventory.warehouses.create')
  createWarehouse(@Payload() input: WarehouseInput) {
    return this.saveWarehouse(input);
  }

  @MessagePattern('inventory.warehouses.update')
  updateWarehouse(@Payload() { id, input }: { id: number; input: Partial<WarehouseInput> }) {
    return this.saveWarehouse(input, id);
  }

  private saveWarehouse(input: Partial<WarehouseInput>, id?: number) {
    return write(() => this.inventory.transaction(async (manager) => {
      const current = id === undefined ? null : await this.inventory.warehouse(id, manager);
      if (id !== undefined && !current) fail(404, 'Depo bulunamadı');
      const next = {
        code: input.code ?? current?.code ?? '',
        name: input.name ?? current?.name ?? '',
        type: (input.type ?? current?.type) as Warehouse['type'],
        active: input.active ?? current?.active ?? true,
        location: input.location === undefined ? current?.location ?? null : input.location,
        teamId: input.teamId === undefined ? current?.teamId ?? null : input.teamId,
      };
      validateWarehouse(next);
      if (next.teamId !== null && !await this.inventory.teamExists(manager, next.teamId)) fail(404, 'Ekip bulunamadı');
      return this.inventory.saveWarehouse(manager, { ...next, code: next.code.trim(), name: next.name.trim() }, id);
    }));
  }

  @MessagePattern('inventory.warehouses.delete')
  async deleteWarehouse(@Payload() id: number) {
    if (!(await write(() => this.inventory.deleteWarehouse(id))).affected) fail(404, 'Depo bulunamadı');
  }

  @MessagePattern('inventory.links.list')
  async listLinks(@Payload() fromWarehouseId: number) {
    await this.getWarehouse(fromWarehouseId);
    return this.inventory.listLinks(fromWarehouseId);
  }

  @MessagePattern('inventory.links.get')
  async getLink(@Payload() { fromWarehouseId, toWarehouseId }: LinkKey) {
    const link = await this.inventory.link(fromWarehouseId, toWarehouseId);
    if (!link) fail(404, 'Depo bağlantısı bulunamadı');
    return link;
  }

  @MessagePattern('inventory.links.create')
  async createLink(@Payload() { fromWarehouseId, toWarehouseId, transferHours }: LinkInput) {
    const link = { fromWarehouseId, toWarehouseId, transferHours };
    validateLink(link);
    await Promise.all([this.getWarehouse(fromWarehouseId), this.getWarehouse(toWarehouseId)]);
    return write(() => this.inventory.insertLink(link));
  }

  @MessagePattern('inventory.links.update')
  async updateLink(@Payload() { fromWarehouseId, toWarehouseId, transferHours }: LinkInput) {
    const link = { fromWarehouseId, toWarehouseId, transferHours };
    validateLink(link);
    const result = await this.inventory.updateLink(fromWarehouseId, toWarehouseId, transferHours);
    if (!result.affected) fail(404, 'Depo bağlantısı bulunamadı');
    return link;
  }

  @MessagePattern('inventory.links.delete')
  async deleteLink(@Payload() { fromWarehouseId, toWarehouseId }: LinkKey) {
    if (!(await this.inventory.deleteLink(fromWarehouseId, toWarehouseId)).affected) {
      fail(404, 'Depo bağlantısı bulunamadı');
    }
  }

  @MessagePattern('inventory.materials.list')
  listMaterials() {
    return this.inventory.listMaterials();
  }

  @MessagePattern('inventory.materials.get')
  async getMaterial(@Payload() id: number) {
    const material = await this.inventory.material(id);
    if (!material) fail(404, 'Malzeme bulunamadı');
    return material;
  }

  @MessagePattern('inventory.materials.create')
  createMaterial(@Payload() input: MaterialInput) {
    const next = { code: input.code, name: input.name, unit: input.unit, isKit: input.isKit ?? false, active: input.active ?? true };
    validateMaterial(next);
    return write(() => this.inventory.saveMaterial({ ...next, code: next.code.trim(), name: next.name.trim() }));
  }

  @MessagePattern('inventory.materials.update')
  updateMaterial(@Payload() { id, input }: { id: number; input: Partial<MaterialInput> }) {
    return write(() => this.inventory.transaction(async (manager) => {
      await this.inventory.lockCatalog(manager);
      const current = await this.inventory.lockMaterial(manager, id);
      if (!current) fail(404, 'Malzeme bulunamadı');
      const next = {
        code: input.code ?? current.code, name: input.name ?? current.name, unit: input.unit ?? current.unit,
        isKit: input.isKit ?? current.isKit, active: input.active ?? current.active,
      };
      validateMaterial(next);
      if (next.isKit && !current.isKit && await this.inventory.hasStockRecord(manager, id)) {
        fail(409, 'Stok kaydı olan malzeme kite dönüştürülemez');
      }
      if (current.isKit && !next.isKit && await this.inventory.hasKitComponents(manager, id)) {
        fail(409, 'Bileşenleri olan kitin türü değiştirilemez');
      }
      if (current.unit !== next.unit) {
        if (await this.inventory.hasStockRecord(manager, id) || await this.inventory.hasStockHistory(manager, id)) {
          fail(409, 'Stok kaydı veya hareketi olan malzemenin birimi değiştirilemez');
        }
        if (await this.inventory.isPlannedForWorkOrder(manager, id)) {
          fail(409, 'İş emri planında kullanılan malzemenin birimi değiştirilemez');
        }
        if (next.unit === 'PIECE' && await this.inventory.hasFractionalUsage(manager, id)) {
          fail(409, 'Kesirli miktarda kullanılan malzeme adet birimine geçirilemez');
        }
      }
      return this.inventory.saveMaterial({ ...next, code: next.code.trim(), name: next.name.trim() }, manager, id);
    }));
  }

  @MessagePattern('inventory.materials.delete')
  deleteMaterial(@Payload() id: number) {
    return write(() => this.inventory.transaction(async (manager) => {
      await this.inventory.lockCatalog(manager);
      if (await this.inventory.hasStock(manager, id)) fail(409, 'Stoklu malzeme silinemez, pasife alınabilir');
      if (await this.inventory.isUsedInKit(manager, id)) fail(409, 'Kitte kullanılan malzeme silinemez, pasife alınabilir');
      if (!(await this.inventory.deleteMaterial(manager, id)).affected) fail(404, 'Malzeme bulunamadı');
    }));
  }

  @MessagePattern('inventory.components.list')
  async listComponents(@Payload() id: number) {
    await this.getMaterial(id);
    return this.inventory.listComponents(id);
  }

  @MessagePattern('inventory.components.replace')
  replaceComponents(@Payload() { id, components }: { id: number; components: ComponentInput[] }) {
    if (!Array.isArray(components) || components.some((entry) => !entry || !isId(entry.componentId) ||
        !Number.isFinite(entry.quantity) || entry.quantity <= 0)) fail(400, 'Geçersiz bileşen veya miktar');
    const ids = components.map(({ componentId }) => componentId);
    if (new Set(ids).size !== ids.length) fail(400, 'Bir bileşen birden fazla kez eklenemez');

    return write(() => this.inventory.transaction(async (manager) => {
      await this.inventory.lockCatalog(manager);
      const kit = await this.inventory.material(id, manager);
      if (!kit) fail(404, 'Malzeme bulunamadı');
      if (!kit.isKit) fail(400, 'Yalnızca kitlere bileşen eklenebilir');
      const materials = await this.inventory.materialsByIds(manager, ids);
      if (materials.length !== ids.length) fail(404, 'Bileşen malzeme bulunamadı');
      const units = new Map(materials.map((material) => [material.id, material.unit]));
      if (components.some(({ componentId, quantity }) => units.get(componentId) === 'PIECE' && !Number.isInteger(quantity))) {
        fail(400, 'Adet birimindeki bileşen miktarı tam sayı olmalıdır');
      }
      if (await this.inventory.hasCycle(manager, id, ids)) fail(409, 'Malzeme ağacında döngü oluşur');
      return this.inventory.replaceComponents(manager, id, components.map(({ componentId, quantity }) => ({ componentId, quantity })));
    }));
  }

  @MessagePattern('inventory.substitutes.list')
  async listSubstitutes(@Payload() id: number) {
    await this.getMaterial(id);
    return this.inventory.listSubstitutes(id);
  }

  @MessagePattern('inventory.substitutes.replace')
  replaceSubstitutes(@Payload() { id, substituteIds }: { id: number; substituteIds: number[] }) {
    if (!Array.isArray(substituteIds) || substituteIds.some((candidate) => !isId(candidate))) {
      fail(400, 'Geçersiz muadil kimliği');
    }
    if (substituteIds.includes(id)) fail(400, 'Malzeme kendisine muadil olamaz');
    if (new Set(substituteIds).size !== substituteIds.length) fail(400, 'Bir muadil birden fazla kez eklenemez');

    return write(() => this.inventory.transaction(async (manager) => {
      await this.inventory.lockCatalog(manager);
      const materials = await this.inventory.materialsByIds(manager, [id, ...substituteIds]);
      if (materials.length !== substituteIds.length + 1) fail(404, 'Malzeme veya muadil bulunamadı');
      return this.inventory.replaceSubstitutes(manager, id, substituteIds);
    }));
  }
}
