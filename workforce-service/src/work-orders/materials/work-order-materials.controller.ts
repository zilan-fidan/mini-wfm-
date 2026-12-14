import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { CorrelationContextService } from '../../common/correlation/correlation-context.service';
import { explodeKit } from '../../inventory/calc/explode-kit';
import { MAX_STOCK_QUANTITY, StockService } from '../../inventory/stock/stock.service';
import { WorkOrderStatus } from '../enums/work-order-status.enum';
import { WorkOrderMaterialsService, type MaterialLine } from './work-order-materials.service';

const format = new Intl.NumberFormat('tr-TR', { maximumSignificantDigits: 21 });
const units = { PIECE: 'adet', METER: 'metre', KG: 'kg' } as const;

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

function validQuantity(quantity: number) {
  return Number.isFinite(quantity) && quantity > 0 &&
    quantity <= MAX_STOCK_QUANTITY && quantity === Number(quantity.toFixed(6));
}

function validateLine(line: MaterialLine) {
  if (!line || !Number.isInteger(line.materialId) || line.materialId < 1 || line.materialId > 2147483647 ||
      !validQuantity(line.quantity)) fail(400, 'Geçersiz malzeme veya miktar');
}

@Controller()
export class WorkOrderMaterialsController {
  constructor(
    private readonly materials: WorkOrderMaterialsService,
    private readonly stock: StockService,
    private readonly correlation: CorrelationContextService,
  ) {}

  @MessagePattern('workOrderMaterials.list')
  async list(@Payload() workOrderId: number) {
    if (!await this.materials.order(workOrderId)) fail(404, 'İş emri bulunamadı');
    return this.materials.list(workOrderId);
  }

  @MessagePattern('workOrderMaterials.replace')
  async replace(@Payload() { workOrderId, materials }: { workOrderId: number; materials: MaterialLine[] }) {
    this.actorId();
    if (!Array.isArray(materials)) fail(400, 'Malzeme listesi zorunludur');
    materials.forEach(validateLine);
    const ids = materials.map(({ materialId }) => materialId);
    if (new Set(ids).size !== ids.length) fail(400, 'Bir malzeme birden fazla kez planlanamaz');

    return this.materials.transaction(async (manager) => {
      const order = await this.materials.order(workOrderId, manager, true);
      if (!order) fail(404, 'İş emri bulunamadı');
      if (order.status !== WorkOrderStatus.OPEN) fail(409, 'Malzeme planı yalnızca açık iş emirlerinde değiştirilebilir');
      await this.materials.lockCatalog(manager);
      const known = await this.materials.materials(manager, ids);
      if (known.length !== ids.length) fail(404, 'Malzeme bulunamadı');
      const byId = new Map(known.map((material) => [material.id, material]));
      if (materials.some(({ materialId, quantity }) => byId.get(materialId)?.unit === 'PIECE' && !Number.isInteger(quantity))) {
        fail(400, 'Adet miktarı tam sayı olmalıdır');
      }
      const current = await this.materials.list(workOrderId, manager);
      const next = [...materials].sort((a, b) => a.materialId - b.materialId);
      if (current.length === next.length && current.every((line, index) =>
        line.materialId === next[index].materialId && line.quantity === next[index].quantity)) return current;

      const rows = await this.materials.replace(manager, workOrderId, next);
      await this.materials.enqueuePlan(manager, order, next);
      return rows;
    });
  }

  @MessagePattern('workOrderMaterials.consume')
  async consume(@Payload() input: MaterialLine & { workOrderId: number }) {
    const actorId = this.actorId();
    validateLine(input);
    const { workOrderId, materialId, quantity } = input;
    return this.materials.transaction(async (manager) => {
      const order = await this.materials.order(workOrderId, manager, true);
      if (!order) fail(404, 'İş emri bulunamadı');
      if (order.status !== WorkOrderStatus.ASSIGNED && order.status !== WorkOrderStatus.IN_PROGRESS) {
        fail(409, 'Malzeme yalnızca atanmış veya devam eden iş emirlerinde kullanılabilir');
      }
      await this.materials.lockCatalog(manager);
      const vehicle = order.teamId === null ? null : await this.materials.vehicle(manager, order.teamId);
      if (!vehicle) fail(409, 'İş emrinin ekibine bağlı aktif araç deposu yok');
      const { byId, componentsByKit } = await this.materials.readTree(manager, materialId);
      const root = byId.get(materialId);
      if (!root) fail(404, 'Malzeme bulunamadı');
      if (root.unit === 'PIECE' && !Number.isInteger(quantity)) fail(400, 'Adet miktarı tam sayı olmalıdır');
      if ([...componentsByKit.values()].some((components) => components.length === 0)) {
        fail(409, 'Bileşeni olmayan kit kullanılamaz');
      }
      // Aynı depoda birden fazla malzeme düşen işlemler, satırları aynı sırada kilitler.
      let expanded: ReturnType<typeof explodeKit>;
      try {
        expanded = explodeKit(materialId, quantity, componentsByKit);
      } catch (error) {
        if (error instanceof RangeError) fail(400, 'Açılan bileşenin miktarı stok kurallarına uygun değil');
        throw error;
      }
      const lines = [...expanded].sort(([a], [b]) => a - b);
      for (const [id, required] of lines) {
        if (!validQuantity(required) || (byId.get(id)?.unit === 'PIECE' && !Number.isInteger(required))) {
          fail(400, 'Açılan bileşenin miktarı stok kurallarına uygun değil');
        }
      }

      const movements = [];
      const balances = [];
      for (const [id, required] of lines) {
        const material = byId.get(id)!;
        const balance = await this.stock.decrease(manager, vehicle.id, id, required);
        if (!balance) {
          const current = await this.stock.balance(manager, vehicle.id, id);
          fail(409, `Yetersiz stok: ${vehicle.code}'de ${format.format(current?.quantity ?? 0)} ${units[material.unit]} ${material.code} var, ${format.format(required)} gerekli`);
        }
        movements.push(await this.stock.record(manager, {
          type: 'CONSUME', materialId: id, quantity: required, workOrderId, actorId,
          fromWarehouseId: vehicle.id, toWarehouseId: null, note: null,
        }));
        balances.push({ warehouseId: vehicle.id, materialId: id, ...balance });
      }
      const occurredAt = new Date().toISOString();
      await this.stock.enqueueChanges(manager, balances.map((balance) => ({ eventType: 'stockChanged', occurredAt, ...balance })));
      return { movements, balances };
    });
  }

  private actorId(): number {
    const actor = this.correlation.getActor();
    if (!actor) fail(401, 'İşlemi gerçekleştiren hesap doğrulanamadı');
    if (actor.role === 'VIEWER') fail(403, 'Bu işlem için yetkiniz yok');
    return actor.id;
  }
}
