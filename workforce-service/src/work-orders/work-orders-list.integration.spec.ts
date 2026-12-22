import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { RpcException } from '@nestjs/microservices';
import { WorkOrder } from './entities/work-order.entity';
import { WorkOrderStatusHistory } from './entities/work-order-status-history.entity';
import { WorkOrderPriority } from './enums/work-order-priority.enum';
import { WorkOrderStatus } from './enums/work-order-status.enum';
import { WorkOrdersService } from './work-orders.service';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('İş emri listesi (PostgreSQL entegrasyon)', () => {
  let db: DataSource;
  let service: WorkOrdersService;
  let createdById: number;
  let teamA: Team;
  let teamB: Team;
  const schema = `work_order_list_test_${process.pid}_${Date.now()}`;
  const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000);

  beforeAll(async () => {
    const entities = [WorkOrder, WorkOrderStatusHistory, Team, WorkforceUser, Account];
    const tables = getMetadataArgsStorage().tables.filter((table) => entities.includes(table.target as typeof WorkOrder));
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
    // synchronize enum tiplerini şemadan önce kurmaya çalışır; şema önceden açılmalı
    await db.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await db.synchronize();
    service = new WorkOrdersService(
      db.getRepository(WorkOrder),
      db,
      { enqueue: jest.fn() } as unknown as WorkOrderOutbox,
    );

    teamA = await db.getRepository(Team).save({ name: 'Saha A' });
    teamB = await db.getRepository(Team).save({ name: 'Saha B' });
    const account = await db.getRepository(Account).save({ username: 'planner', passwordHash: 'test', role: AccountRole.ADMIN });

    createdById = account.id;
    let seq = 0;
    const save = (data: Partial<WorkOrder>) => {
      seq += 1;
      return db.getRepository(WorkOrder).save({
        code: `IE-TEST-${String(seq).padStart(3, '0')}`,
        title: `İş emri ${seq}`,
        priority: WorkOrderPriority.MEDIUM,
        status: WorkOrderStatus.OPEN,
        dueAt: future,
        createdById: account.id,
        // createdAt sırası ekleme sırasıyla aynı olsun
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, seq)),
        ...data,
      });
    };

    // Öncelikler karışık sırada eklenir
    await save({ code: 'IE-TEST-LOW', title: 'Trafo bakımı', priority: WorkOrderPriority.LOW, teamId: teamA.id, dueAt: past });
    await save({ priority: WorkOrderPriority.URGENT, teamId: teamA.id, status: WorkOrderStatus.ASSIGNED, dueAt: past, location: { lat: 41, lng: 29 } });
    await save({ priority: WorkOrderPriority.MEDIUM, teamId: teamB.id });
    await save({ priority: WorkOrderPriority.HIGH, teamId: teamA.id, status: WorkOrderStatus.IN_PROGRESS });
    await save({ priority: WorkOrderPriority.LOW, title: 'Trafo kontrolü', teamId: teamA.id, dueAt: past });
    // Süresi geçmiş ama kapanmış: isOverdue her zaman false
    await save({ priority: WorkOrderPriority.HIGH, status: WorkOrderStatus.COMPLETED, dueAt: past });
    await save({ priority: WorkOrderPriority.URGENT, status: WorkOrderStatus.CANCELLED, dueAt: past });
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it('konum filtresini diğer liste filtreleriyle birleştirir', async () => {
    const result = await service.findAllWorkOrders({ hasLocation: true, overdue: true, teamId: teamA.id });

    expect(result.total).toBe(1);
    expect(result.data[0]).toMatchObject({ code: 'IE-TEST-002', location: { lat: 41, lng: 29 } });
    expect((await service.findAllWorkOrders({ hasLocation: true, teamId: teamB.id })).total).toBe(0);
  });

  it('varsayılan sıralama createdAt desc', async () => {
    const result = await service.findAllWorkOrders({});

    expect(result.total).toBe(7);
    expect(result.data.map((wo) => wo.code)).toEqual([
      'IE-TEST-007', 'IE-TEST-006', 'IE-TEST-005', 'IE-TEST-004', 'IE-TEST-003', 'IE-TEST-002', 'IE-TEST-LOW',
    ]);
  });

  it('priority desc önem sırasına göre sıralar (URGENT en üstte), alfabetik değil', async () => {
    const result = await service.findAllWorkOrders({ sortBy: 'priority', sortOrder: 'desc' });

    expect(result.data.map((wo) => wo.priority)).toEqual([
      'URGENT', 'URGENT', 'HIGH', 'HIGH', 'MEDIUM', 'LOW', 'LOW',
    ]);
  });

  it('priority asc LOW ile başlar, URGENT ile biter', async () => {
    const result = await service.findAllWorkOrders({ sortBy: 'priority', sortOrder: 'asc' });
    const priorities = result.data.map((wo) => wo.priority);

    expect(priorities[0]).toBe('LOW');
    expect(priorities.at(-1)).toBe('URGENT');
  });

  it('her kayıtta ekip id ve adı bulunur; ekipsiz kayıtta team null', async () => {
    const result = await service.findAllWorkOrders({ search: 'IE-TEST-LOW' });

    expect(result.data[0].team).toEqual({ id: teamA.id, name: 'Saha A' });

    const unassigned = await service.findAllWorkOrders({ status: [WorkOrderStatus.COMPLETED] });
    expect(unassigned.data[0].team).toBeNull();
  });

  it('isOverdue: süresi geçmiş ve açık olan true, gelecekteki false', async () => {
    const result = await service.findAllWorkOrders({ sortBy: 'createdAt', sortOrder: 'asc' });
    const byCode = Object.fromEntries(result.data.map((wo) => [wo.code, wo.isOverdue]));

    expect(byCode['IE-TEST-LOW']).toBe(true); // OPEN, geçmiş
    expect(byCode['IE-TEST-002']).toBe(true); // ASSIGNED, geçmiş
    expect(byCode['IE-TEST-003']).toBe(false); // gelecekte
    expect(byCode['IE-TEST-004']).toBe(false); // gelecekte
  });

  it('isOverdue kapanmış iş emirlerinde süresi geçmiş olsa bile her zaman false', async () => {
    const result = await service.findAllWorkOrders({
      status: [WorkOrderStatus.COMPLETED, WorkOrderStatus.CANCELLED],
    });

    expect(result.total).toBe(2);
    result.data.forEach((wo) => expect(wo.isOverdue).toBe(false));
  });

  it('overdue=true yalnızca süresi geçmiş ve kapanmamış kayıtları döner', async () => {
    const result = await service.findAllWorkOrders({ overdue: true });

    expect(result.total).toBe(3);
    result.data.forEach((wo) => {
      expect(wo.isOverdue).toBe(true);
      expect(['COMPLETED', 'CANCELLED']).not.toContain(wo.status);
    });
  });

  it('search kod veya başlıkta büyük/küçük harf duyarsız arar', async () => {
    expect((await service.findAllWorkOrders({ search: 'trafo' })).total).toBe(2);
    expect((await service.findAllWorkOrders({ search: 'ie-test-low' })).total).toBe(1);
  });

  it('tamamlanma gününü İstanbul saatine göre durum geçmişinden filtreler', async () => {
    const orders = db.getRepository(WorkOrder);
    const completed = await orders.findOneByOrFail({ code: 'IE-TEST-006' });
    const open = await orders.findOneByOrFail({ code: 'IE-TEST-LOW' });
    await db.getRepository(WorkOrderStatusHistory).save([
      { workOrderId: completed.id, toStatus: WorkOrderStatus.COMPLETED, changedAt: new Date('2026-12-14T21:30:00Z') },
      { workOrderId: completed.id, toStatus: WorkOrderStatus.COMPLETED, changedAt: new Date('2026-12-15T18:00:00Z') },
      { workOrderId: open.id, toStatus: WorkOrderStatus.OPEN, changedAt: new Date('2026-12-14T22:00:00Z') },
    ].map((entry) => ({ ...entry, changedById: createdById })));

    const result = await service.findAllWorkOrders({ completedOn: '2026-12-15' });
    expect(result.total).toBe(1);
    expect(result.data.map(({ code }) => code)).toEqual([completed.code]);
    expect((await service.findAllWorkOrders({ completedOn: '2026-12-14' })).total).toBe(0);
  });

  it('status birden fazla değer alabilir', async () => {
    const result = await service.findAllWorkOrders({
      status: [WorkOrderStatus.OPEN, WorkOrderStatus.ASSIGNED],
    });

    expect(result.total).toBe(4);
  });

  it('tüm filtreler birlikte kullanılabilir', async () => {
    const result = await service.findAllWorkOrders({
      search: 'trafo',
      status: [WorkOrderStatus.OPEN, WorkOrderStatus.ASSIGNED],
      priority: WorkOrderPriority.LOW,
      teamId: teamA.id,
      overdue: true,
      sortBy: 'dueAt',
      sortOrder: 'asc',
      page: 1,
      limit: 5,
    });

    expect(result.total).toBe(2);
    expect(result.data.map((wo) => wo.title).sort()).toEqual(['Trafo bakımı', 'Trafo kontrolü']);
  });

  it('sayfalama total değerini değiştirmez', async () => {
    const page1 = await service.findAllWorkOrders({ page: 1, limit: 3 });
    const page3 = await service.findAllWorkOrders({ page: 3, limit: 3 });

    expect(page1.data).toHaveLength(3);
    expect(page3.data).toHaveLength(1);
    expect(page1.total).toBe(7);
    expect(page3.total).toBe(7);
  });

  it('izin verilmeyen sortBy 400 verir ve tablo yerinde kalır', async () => {
    await expect(service.findAllWorkOrders({ sortBy: 'name;DROP TABLE team' })).rejects.toBeInstanceOf(RpcException);
    expect(await db.getRepository(Team).count()).toBe(2);
  });

  it('başlangıç ilk "devam ediyor", bitiş kapanış anıdır; geçmişi olmayanlarda ikisi de null', async () => {
    const done = await db.getRepository(WorkOrder).save({
      code: 'IE-TEST-TIMES', title: 'Zaman testi', priority: WorkOrderPriority.LOW,
      status: WorkOrderStatus.COMPLETED, dueAt: future, createdById,
    });
    const fresh = (await service.findAllWorkOrders({ search: 'IE-TEST-LOW' })).data[0];
    const startedAt = new Date('2026-03-01T08:00:00Z');
    const finishedAt = new Date('2026-03-01T11:30:00Z');
    const history = db.getRepository(WorkOrderStatusHistory);
    const row = (toStatus: WorkOrderStatus, fromStatus: WorkOrderStatus, changedAt: Date) =>
      ({ workOrderId: done.id, fromStatus, toStatus, changedById: createdById, changedAt });
    await history.insert([
      row(WorkOrderStatus.ASSIGNED, WorkOrderStatus.OPEN, new Date('2026-03-01T07:00:00Z')),
      row(WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.ASSIGNED, startedAt),
      row(WorkOrderStatus.COMPLETED, WorkOrderStatus.IN_PROGRESS, finishedAt),
    ]);

    try {
      const after = await service.findAllWorkOrders({ limit: 100 });
      expect(after.data.find(({ id }) => id === done.id)).toMatchObject({ startedAt, finishedAt });
      expect(after.data.find(({ id }) => id === fresh.id)).toMatchObject({ startedAt: null, finishedAt: null });
    } finally {
      await history.delete({ workOrderId: done.id });
      await db.getRepository(WorkOrder).delete({ id: done.id });
    }
  });

  it('istenen kimliklerin iş emri özetini ekip adı ve gecikme bilgisiyle döner', async () => {
    const { data } = await service.findAllWorkOrders({ search: 'IE-TEST-LOW' });
    const low = data[0];

    const summaries = await service.findWorkOrderSummaries([low.id, 2147483647]);
    expect(summaries).toEqual([{
      id: low.id, code: 'IE-TEST-LOW', title: 'Trafo bakımı',
      status: WorkOrderStatus.OPEN, priority: WorkOrderPriority.LOW,
      teamName: teamA.name, isOverdue: true,
    }]);
    expect(await service.findWorkOrderSummaries([])).toEqual([]);
  });

  describe('Mekânsal iş emri sorguları', () => {
    const kadikoy = { minLng: 29.00, minLat: 40.97, maxLng: 29.05, maxLat: 40.99 };
    const taksim = { lat: 41.037, lng: 28.985 };
    const teamFilter = () => ({
      status: [WorkOrderStatus.ASSIGNED],
      priority: [WorkOrderPriority.HIGH],
      teamId: [teamA.id],
      overdue: true,
    });

    function spatialFixture(code: string, data: Partial<WorkOrder>): Partial<WorkOrder> {
      return {
        code,
        title: code,
        status: WorkOrderStatus.ASSIGNED,
        priority: WorkOrderPriority.HIGH,
        teamId: teamA.id,
        dueAt: past,
        createdById,
        ...data,
      };
    }

    afterEach(async () => {
      await db.getRepository(WorkOrder).createQueryBuilder().delete()
        .where('code LIKE :pattern', { pattern: 'GEO-%' }).execute();
    });

    it('Kadıköy kutusunu, kutu sınırını ve dört filtreyi uygular', async () => {
      const inside = { lat: 40.98, lng: 29.02 };
      await db.getRepository(WorkOrder).insert([
        spatialFixture('GEO-inside', { location: inside }),
        spatialFixture('GEO-edge', { location: { lat: 40.97, lng: 29.00 } }),
        spatialFixture('GEO-outside', { location: { lat: 40.98, lng: 29.050001 } }),
        spatialFixture('GEO-null', { location: null }),
        spatialFixture('GEO-status', { location: inside, status: WorkOrderStatus.OPEN }),
        spatialFixture('GEO-priority', { location: inside, priority: WorkOrderPriority.LOW }),
        spatialFixture('GEO-team', { location: inside, teamId: teamB.id }),
        spatialFixture('GEO-future', { location: inside, dueAt: future }),
      ]);

      const { items, truncated } = await service.findMapWorkOrders({ ...kadikoy, ...teamFilter() });
      expect(truncated).toBe(false);
      expect(items.map(({ code }) => code)).toEqual(['GEO-inside', 'GEO-edge']);
      expect(items[0]).toEqual({
        id: expect.any(Number), code: 'GEO-inside', title: 'GEO-inside',
        status: WorkOrderStatus.ASSIGNED, priority: WorkOrderPriority.HIGH,
        teamId: teamA.id, teamName: teamA.name, isOverdue: true, location: inside,
      });
    });

    it('iptal edilmiş iş emirlerini durum filtresinde istense bile döndürmez', async () => {
      const location = { lat: 40.98, lng: 29.02 };
      await db.getRepository(WorkOrder).insert([
        spatialFixture('GEO-active', { location }),
        spatialFixture('GEO-cancelled', { location, status: WorkOrderStatus.CANCELLED }),
      ]);

      const all = await service.findMapWorkOrders(kadikoy);
      expect(all.items.map(({ code }) => code)).toEqual(['GEO-active']);

      const cancelledOnly = await service.findMapWorkOrders({ ...kadikoy, status: [WorkOrderStatus.CANCELLED] });
      expect(cancelledOnly.items).toEqual([]);
    });

    it('tam 2.000 kayıtta truncated false, 2.001 kayıtta true olur', async () => {
      const location = { lat: 40.98, lng: 29.02 };
      const repository = db.getRepository(WorkOrder);
      await repository.insert(Array.from({ length: 2000 }, (_, index) =>
        spatialFixture(`GEO-cap-${index}`, { location })));

      const full = await service.findMapWorkOrders(kadikoy);
      expect(full.items).toHaveLength(2000);
      expect(full.truncated).toBe(false);

      await repository.insert(spatialFixture('GEO-over-cap', { location }));
      const capped = await service.findMapWorkOrders(kadikoy);
      expect(capped.items).toEqual(full.items);
      expect(capped.truncated).toBe(true);
    });

    it('Taksim çevresindeki açık kayıtları metreye göre sıralar ve 50 ile sınırlar', async () => {
      await db.getRepository(WorkOrder).insert([
        ...Array.from({ length: 51 }, (_, index) =>
          spatialFixture(`GEO-near-${index}`, {
            location: { lat: taksim.lat + (51 - index) * 0.0001, lng: taksim.lng },
          })),
        spatialFixture('GEO-closed', { location: taksim, status: WorkOrderStatus.COMPLETED }),
        spatialFixture('GEO-cancelled', { location: taksim, status: WorkOrderStatus.CANCELLED }),
        spatialFixture('GEO-far', { location: { lat: 41.08, lng: taksim.lng } }),
        spatialFixture('GEO-no-point', { location: null }),
      ]);

      const items = await service.findNearbyWorkOrders({ ...taksim, radius: 2000 });
      expect(items.map(({ code }) => code)).toEqual(
        Array.from({ length: 50 }, (_, index) => `GEO-near-${50 - index}`),
      );
      expect(items[0].distanceM).toBeGreaterThan(10);
      expect(items[0].distanceM).toBeLessThan(12);
      const distances = items.map(({ distanceM }) => distanceM);
      expect(distances).toEqual([...distances].sort((a, b) => a - b));
      expect(distances[49]).toBeLessThan(2000);

      expect(await service.findNearbyWorkOrders({ ...taksim, radius: 10 })).toEqual([]);
    });
  });
});
