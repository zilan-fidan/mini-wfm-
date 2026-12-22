import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { RpcException } from '@nestjs/microservices';
import { QueryFailedError, Repository } from 'typeorm';
import { Warehouse } from '../inventory/inventory.entity';
import { Team } from '../teams/entities/team.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { Vehicle, vehicleStatuses, vehicleTypes } from './vehicle.entity';

export type VehicleInput = Pick<Vehicle,
  'plate' | 'name' | 'type' | 'status' | 'odometerKm' | 'trackingDeviceId' | 'contractor' | 'teamId' | 'warehouseId'>;

// Kullanımdaki aracın ekibi sahada bir işi yürütüyorsa "çalışıyor", yoksa "müsait".
// Ekibi olmayan ya da hizmette olmayan araç için iş durumu yoktur.
export type VehicleWorkStatus = 'WORKING' | 'AVAILABLE' | null;

const PLATE = /^(0[1-9]|[1-7]\d|8[01])[A-Z]{1,3}\d{2,5}$/;

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

const isId = (value: unknown) => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 2147483647;
const optionalText = (value: unknown, max: number) =>
  value === null || (typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max);

// Plakalarda Türkçe harf yoktur: "i" → "I" olmalı (tr-TR ile "İ" olur ve geçersiz sayılırdı)
export function normalizePlate(plate: string) {
  return plate.replace(/\s+/g, '').toUpperCase();
}

export function validateVehicle(input: VehicleInput) {
  if (typeof input.plate !== 'string' || !PLATE.test(input.plate)) fail(400, 'Geçersiz plaka (ör. 06 ABC 123)');
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 100) fail(400, 'Araç adı zorunludur');
  if (!vehicleTypes.includes(input.type)) fail(400, 'Geçersiz araç tipi');
  if (!vehicleStatuses.includes(input.status)) fail(400, 'Geçersiz araç durumu');
  if (input.odometerKm !== null && (!Number.isInteger(input.odometerKm) || input.odometerKm < 0 || input.odometerKm > 10_000_000)) {
    fail(400, 'Geçersiz kilometre');
  }
  if (!optionalText(input.trackingDeviceId, 100) || !optionalText(input.contractor, 200)) fail(400, 'Geçersiz araç bilgisi');
  if ((input.teamId !== null && !isId(input.teamId)) || (input.warehouseId !== null && !isId(input.warehouseId))) {
    fail(400, 'Geçersiz ekip veya depo');
  }
}

@Injectable()
export class VehiclesService {
  constructor(@InjectRepository(Vehicle) private readonly vehicles: Repository<Vehicle>) {}

  async list() {
    const rows = await this.vehicles
      .createQueryBuilder('v')
      .leftJoin(Team, 'team', 'team.id = v.teamId')
      .leftJoin(Warehouse, 'warehouse', 'warehouse.id = v.warehouseId')
      .select('v.id', 'id')
      .addSelect('v.plate', 'plate')
      .addSelect('v.name', 'name')
      .addSelect('v.type', 'type')
      .addSelect('v.status', 'status')
      .addSelect('v.odometerKm', 'odometerKm')
      .addSelect('v.trackingDeviceId', 'trackingDeviceId')
      .addSelect('v.contractor', 'contractor')
      .addSelect('v.teamId', 'teamId')
      .addSelect('team.name', 'teamName')
      .addSelect('v.warehouseId', 'warehouseId')
      .addSelect('warehouse.code', 'warehouseCode')
      .addSelect('v.createdAt', 'createdAt')
      .addSelect('v.updatedAt', 'updatedAt')
      .addSelect((sub) => sub
        .select('COUNT(*) > 0')
        .from(WorkOrder, 'wo')
        .where('wo.teamId = v.teamId')
        .andWhere('wo.status = :inProgress', { inProgress: WorkOrderStatus.IN_PROGRESS }), 'teamWorking')
      .orderBy('v.createdAt', 'DESC')
      .addOrderBy('v.id', 'DESC')
      .getRawMany<Vehicle & { teamName: string | null; warehouseCode: string | null; teamWorking: boolean }>();

    return rows.map(({ teamWorking, ...vehicle }) => ({
      ...vehicle,
      workStatus: (vehicle.status === 'IN_SERVICE' && vehicle.teamId !== null
        ? teamWorking ? 'WORKING' : 'AVAILABLE'
        : null) as VehicleWorkStatus,
    }));
  }

  async save(input: Partial<VehicleInput>, id?: number) {
    return this.vehicles.manager.transaction(async (manager) => {
      const current = id === undefined ? null : await manager.findOneBy(Vehicle, { id });
      if (id !== undefined && !current) fail(404, 'Araç bulunamadı');
      const pick = <K extends keyof VehicleInput>(key: K, fallback: VehicleInput[K]) =>
        input[key] === undefined ? current?.[key] ?? fallback : input[key];
      const trimOrNull = (value: string | null) => (value === null ? null : value.trim() || null);

      const next: VehicleInput = {
        plate: normalizePlate(String(pick('plate', ''))),
        name: pick('name', ''),
        type: pick('type', 'PICKUP_4X4' as VehicleInput['type']),
        status: pick('status', 'IN_SERVICE' as VehicleInput['status']),
        odometerKm: pick('odometerKm', null),
        trackingDeviceId: pick('trackingDeviceId', null),
        contractor: pick('contractor', null),
        teamId: pick('teamId', null),
        warehouseId: pick('warehouseId', null),
      };
      if (input.type === undefined && !current) fail(400, 'Araç tipi zorunludur');
      validateVehicle(next);

      if (next.teamId !== null && !await manager.existsBy(Team, { id: next.teamId })) fail(404, 'Ekip bulunamadı');
      if (next.warehouseId !== null) {
        const warehouse = await manager.findOneBy(Warehouse, { id: next.warehouseId });
        if (!warehouse) fail(404, 'Depo bulunamadı');
        if (warehouse.type !== 'VEHICLE') fail(400, 'Araca yalnızca araç deposu bağlanabilir');
      }

      const values = {
        ...next,
        name: next.name.trim(),
        trackingDeviceId: trimOrNull(next.trackingDeviceId),
        contractor: trimOrNull(next.contractor),
      };
      try {
        const saved = await manager.save(Vehicle, id === undefined ? manager.create(Vehicle, values) : { ...values, id });
        return manager.findOneByOrFail(Vehicle, { id: saved.id });
      } catch (error) {
        if (error instanceof QueryFailedError) {
          const { constraint } = error.driverError as { constraint?: string };
          if (constraint === 'uq_vehicle_plate') fail(409, 'Bu plaka zaten kayıtlı');
          if (constraint === 'uq_vehicle_warehouse') fail(409, 'Bu araç deposu başka bir araca bağlı');
        }
        throw error;
      }
    });
  }
}
