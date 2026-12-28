import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { RpcException } from '@nestjs/microservices';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { Warehouse } from '../inventory/inventory.entity';
import { Team } from '../teams/entities/team.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatusHistory } from '../work-orders/entities/work-order-status-history.entity';
import { WorkOrderPriority } from '../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { Vehicle } from './vehicle.entity';
import { VehiclesService } from './vehicles.service';

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('Araçlar (PostgreSQL entegrasyon)', () => {
  let db: DataSource;
  let service: VehiclesService;
  let busyTeam: Team;
  let idleTeam: Team;
  let accountId: number;
  const schema = `vehicle_test_${process.pid}_${Date.now()}`;

  const rpcError = async (promise: Promise<unknown>) => {
    const error = await promise.then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(RpcException);
    return (error as RpcException).getError();
  };

  beforeAll(async () => {
    const entities = [Vehicle, Warehouse, Team, WorkOrder, WorkOrderStatusHistory, WorkforceUser, Account];
    const tables = getMetadataArgsStorage().tables.filter((table) => entities.includes(table.target as typeof Vehicle));
    const originalSchemas = tables.map((table) => table.schema);
    tables.forEach((table) => { table.schema = schema; });
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.WORK_ORDERS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities,
        namingStrategy: new SnakeNamingStrategy(),
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = originalSchemas[index]; });
    }
    await db.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await db.synchronize();
    service = new VehiclesService(db.getRepository(Vehicle));

    busyTeam = await db.getRepository(Team).save({ name: 'Saha A' });
    idleTeam = await db.getRepository(Team).save({ name: 'Saha B' });
    accountId = (await db.getRepository(Account).save({ username: 'planner', passwordHash: 'x', role: AccountRole.ADMIN })).id;
    await db.getRepository(WorkOrder).save({
      code: 'IE-VEH-1', title: 'Hat bakımı', priority: WorkOrderPriority.MEDIUM, status: WorkOrderStatus.IN_PROGRESS,
      teamId: busyTeam.id, dueAt: new Date(Date.now() + 86_400_000), createdById: accountId,
    });
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  afterEach(() => db.getRepository(Vehicle).clear());

  it('plakayı boşluksuz büyük harfe çevirip kaydeder; aynı plaka ikinci kez eklenemez', async () => {
    const saved = await service.save({ plate: '06 gbi 363', name: '06 GBI 363', type: 'PICKUP_4X4', teamId: busyTeam.id });
    expect(saved).toMatchObject({ plate: '06GBI363', status: 'IN_SERVICE', odometerKm: null, teamId: busyTeam.id });

    expect(await rpcError(service.save({ plate: '06GBI363', name: 'Kopya', type: 'VAN' })))
      .toEqual({ statusCode: 409, message: 'Bu plaka zaten kayıtlı' });
  });

  it('iş durumu: ekibi sahada iş yürüten araç çalışıyor, diğeri müsait; ekipsiz veya bakımdaki araçta yok', async () => {
    await service.save({ plate: '06AAA111', name: 'A', type: 'PICKUP_4X4', teamId: busyTeam.id });
    await service.save({ plate: '06BBB222', name: 'B', type: 'VAN', teamId: idleTeam.id });
    await service.save({ plate: '06CCC333', name: 'C', type: 'CAR' });
    await service.save({ plate: '06DDD444', name: 'D', type: 'TRUCK', teamId: busyTeam.id, status: 'MAINTENANCE' });

    const byPlate = new Map((await service.list()).map((v) => [v.plate, v]));
    expect(byPlate.get('06AAA111')).toMatchObject({ workStatus: 'WORKING', teamName: 'Saha A' });
    expect(byPlate.get('06BBB222')).toMatchObject({ workStatus: 'AVAILABLE', teamName: 'Saha B' });
    expect(byPlate.get('06CCC333')).toMatchObject({ workStatus: null, teamName: null });
    expect(byPlate.get('06DDD444')).toMatchObject({ workStatus: null });
  });

  it('güncelleme yalnızca gönderilen alanları değiştirir', async () => {
    const { id } = await service.save({ plate: '06EEE555', name: 'E', type: 'BUCKET_TRUCK', odometerKm: 1200 });
    const updated = await service.save({ odometerKm: 1500, status: 'MAINTENANCE' }, id);
    expect(updated).toMatchObject({ plate: '06EEE555', name: 'E', type: 'BUCKET_TRUCK', odometerKm: 1500, status: 'MAINTENANCE' });
    expect(await rpcError(service.save({ name: 'X' }, 999999))).toEqual({ statusCode: 404, message: 'Araç bulunamadı' });
  });

  it('geçersiz plaka, olmayan ekip ve araç türünde olmayan depo reddedilir', async () => {
    expect(await rpcError(service.save({ plate: 'ABC', name: 'X', type: 'VAN' })))
      .toEqual({ statusCode: 400, message: 'Geçersiz plaka (ör. 06 ABC 123)' });
    expect(await rpcError(service.save({ plate: '06FFF666', name: 'X', type: 'VAN', teamId: 999999 })))
      .toEqual({ statusCode: 404, message: 'Ekip bulunamadı' });

    const central = await db.getRepository(Warehouse).save({
      code: 'MRK-V', name: 'Merkez', type: 'CENTRAL', location: { lat: 41, lng: 29 }, teamId: null, active: true,
    });
    expect(await rpcError(service.save({ plate: '06FFF666', name: 'X', type: 'VAN', warehouseId: central.id })))
      .toEqual({ statusCode: 400, message: 'Araca yalnızca araç deposu bağlanabilir' });
  });
});
