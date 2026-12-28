import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { CorrelationContextService } from '../../common/correlation/correlation-context.service';
import { MAX_STOCK_QUANTITY, StockService, type MovementFilters } from './stock.service';

type StockInput = { warehouseId: number; materialId: number; quantity: number; note?: string };
type TransferInput = Omit<StockInput, 'warehouseId'> & { fromWarehouseId: number; toWarehouseId: number };
type MovementInput = Omit<StockInput, 'warehouseId'> & { fromWarehouseId: number | null; toWarehouseId: number | null };
const number = new Intl.NumberFormat('tr-TR', { maximumSignificantDigits: 21 });
const units = { PIECE: 'adet', METER: 'metre', KG: 'kg' } as const;

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

@Controller()
export class StockController {
  constructor(private readonly stock: StockService, private readonly correlation: CorrelationContextService) {}

  @MessagePattern('stock.in')
  stockIn(@Payload() { warehouseId, ...input }: StockInput) {
    return this.change('IN', { ...input, fromWarehouseId: null, toWarehouseId: warehouseId });
  }

  @MessagePattern('stock.out')
  stockOut(@Payload() { warehouseId, ...input }: StockInput) {
    return this.change('OUT', { ...input, fromWarehouseId: warehouseId, toWarehouseId: null });
  }

  @MessagePattern('stock.transfer')
  transfer(@Payload() input: TransferInput) {
    return this.change('TRANSFER', input);
  }

  @MessagePattern('stock.list')
  async list(@Payload() { warehouseId, ...filters }: { warehouseId: number; page?: number; limit?: number; search?: string; hideZero?: boolean }) {
    if (!await this.stock.warehouseExists(warehouseId)) fail(404, 'Depo bulunamadı');
    return this.stock.list(warehouseId, filters);
  }

  @MessagePattern('stock.movements')
  movements(@Payload() filters: MovementFilters) {
    const from = filters.from?.length === 10 ? filters.from + 'T00:00:00+03:00' : filters.from;
    const exclusiveEnd = filters.to?.length === 10;
    const to = exclusiveEnd
      ? new Date(Date.parse(filters.to + 'T00:00:00+03:00') + 86_400_000).toISOString()
      : filters.to;
    if (from && to && (Date.parse(from) > Date.parse(to) || (exclusiveEnd && Date.parse(from) === Date.parse(to)))) {
      fail(400, 'Başlangıç tarihi bitiş tarihinden sonra olamaz');
    }
    return this.stock.movements({ ...filters, from, to }, exclusiveEnd);
  }

  private async change(type: 'IN' | 'OUT' | 'TRANSFER', input: MovementInput) {
    const actor = this.correlation.getActor();
    if (!actor) fail(401, 'İşlemi gerçekleştiren hesap doğrulanamadı');
    if (actor.role === 'VIEWER') fail(403, 'Bu işlem için yetkiniz yok');
    const { materialId, quantity, fromWarehouseId, toWarehouseId } = input;
    const note = input.note?.trim() || null;
    if (!Number.isFinite(quantity) || quantity <= 0) fail(400, 'Miktar sıfırdan büyük olmalıdır');
    if (quantity > MAX_STOCK_QUANTITY || quantity !== Number(quantity.toFixed(6))) {
      fail(400, 'Miktar en fazla 1.000.000.000 ve en çok altı ondalık basamak olabilir');
    }
    if (type === 'OUT' && !note) fail(400, 'Stok çıkışında not zorunludur');
    if (fromWarehouseId === toWarehouseId) fail(400, 'Kaynak ve hedef depo aynı olamaz');
    // Ters yönlü iki transfer stok satırlarını aynı sırada günceller.
    const ids = [fromWarehouseId, toWarehouseId].filter((id): id is number => id !== null).sort((a, b) => a - b);

    return this.stock.transaction(async (manager) => {
      const material = await this.stock.material(manager, materialId);
      if (!material) fail(404, 'Malzeme bulunamadı');
      if (material.isKit) fail(400, 'Kitler stok kaydı olarak tutulamaz');
      if (material.unit === 'PIECE' && !Number.isInteger(quantity)) fail(400, 'Adet miktarı tam sayı olmalıdır');
      const warehouses = await this.stock.warehouses(manager, ids);
      if (warehouses.length !== ids.length) fail(404, 'Depo bulunamadı');

      const balances: { warehouseId: number; materialId: number; quantity: number; version: number }[] = [];
      for (const warehouse of warehouses) {
        const updated = warehouse.id === fromWarehouseId
          ? await this.stock.decrease(manager, warehouse.id, materialId, quantity)
          : await this.stock.increase(manager, warehouse.id, materialId, quantity);
        if (!updated) {
          if (warehouse.id !== fromWarehouseId) fail(409, `Stok üst sınırı aşılıyor: ${warehouse.code}`);
          const current = await this.stock.balance(manager, warehouse.id, materialId);
          fail(409, `Yetersiz stok: ${warehouse.code}'de ${number.format(current?.quantity ?? 0)} ${units[material.unit]} ${material.code} var, ${number.format(quantity)} istendi`);
        }
        balances.push({ warehouseId: warehouse.id, materialId, ...updated });
      }

      const movement = await this.stock.record(manager, {
        type, materialId, quantity, fromWarehouseId, toWarehouseId, actorId: actor.id, note, workOrderId: null,
      });
      await this.stock.enqueueChanges(manager, balances.map((balance) => ({
        eventType: 'stockChanged', occurredAt: movement.createdAt.toISOString(), ...balance,
      })));
      return { movement, balances };
    });
  }
}
