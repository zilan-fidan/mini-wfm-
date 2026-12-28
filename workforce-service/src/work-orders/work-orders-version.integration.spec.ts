import { WorkOrderLocationHistory } from './entities/work-order-location-history.entity';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { RpcException } from '@nestjs/microservices';
import { WorkOrder } from './entities/work-order.entity';
import { WorkOrderStatusHistory } from './entities/work-order-status-history.entity';
import { WorkOrderPriority } from './enums/work-order-priority.enum';
import { WorkOrderStatus } from './enums/work-order-status.enum';
import { WorkOrdersService } from './work-orders.service';
import { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { WORK_ORDER_ASSIGNED, WORK_ORDER_STATUS_CHANGED } from '../events/work-order-events';
import { WORK_ORDER_VERSION_CONFLICT_MESSAGE } from './constants/work-order-errors';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';

const rpcError = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (error as RpcException).getError() as { statusCode: number; message: string };
  }
  throw new Error('Hata bekleniyordu');
};

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('İş emri optimistic locking (PostgreSQL entegrasyon)', () => {
  let db: DataSource;
  let service: WorkOrdersService;
  let accountId: number;
  const publishOne = jest.fn();
  let outbox: WorkOrderOutbox;
  const entries = () => db.getRepository(OutboxEvent).find({ order: { id: 'ASC' } });
  const schema = `work_order_version_test_${process.pid}_${Date.now()}`;
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
  let seq = 0;

  const createWorkOrder = (status = WorkOrderStatus.OPEN) => {
    seq += 1;
    return db.getRepository(WorkOrder).save({
      code: `IE-VER-${String(seq).padStart(3, '0')}`,
      title: `İş emri ${seq}`,
      priority: WorkOrderPriority.MEDIUM,
      status,
      dueAt: future,
      createdById: accountId,
    });
  };

  const reload = (id: number) => db.getRepository(WorkOrder).findOneByOrFail({ id });

  beforeAll(async () => {
    const entities = [WorkOrder, WorkOrderStatusHistory, WorkOrderLocationHistory, Team, WorkforceUser, Account, OutboxEvent];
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
    outbox = new WorkOrderOutbox(db, new CorrelationContextService(), { publishOne } as unknown as WorkOrderEventsPublisher);
    service = new WorkOrdersService(
      db.getRepository(WorkOrder),
      db,
      outbox,
    );

    const account = await db.getRepository(Account).save({ username: 'planner', passwordHash: 'test', role: AccountRole.ADMIN });
    accountId = account.id;
  });

  beforeEach(async () => {
    publishOne.mockReset();
    await db.getRepository(OutboxEvent).clear();
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it('atanan işe konum ekler, geçmişi ve aktif ekip üyesine bildirim olayını aynı işlemde kaydeder', async () => {
    const order = await createWorkOrder(WorkOrderStatus.ASSIGNED);
    const team = await db.getRepository(Team).save({ name: 'Konum ekibi', isActive: true });
    const member = await db.getRepository(WorkforceUser).save({
      firstname: 'Saha', lastname: 'Personeli', registrationNumber: 'LOCATION-01', teamId: team.id, isActive: true,
    });
    await db.query(`UPDATE "${schema}".work_order SET team_id = $1 WHERE id = $2`, [team.id, order.id]);
    const location = { lat: 41.037, lng: 28.986 };
    const edit = { actorId: accountId, role: 'PLANNER', locationOnly: true };

    const result = await service.updateWorkOrder(order.id, order.version, { location, address: 'Taksim' }, edit);
    expect(result).toMatchObject({ status: WorkOrderStatus.ASSIGNED, teamId: team.id, location, version: order.version + 1 });
    expect(await db.manager.findOneBy(WorkOrderLocationHistory, { workOrderId: order.id }))
      .toMatchObject({ changedById: accountId, previousLocation: null, newLocation: location, newAddress: 'Taksim' });
    expect(await entries()).toEqual([expect.objectContaining({ payload: expect.objectContaining({
      eventType: 'workOrderLocationChanged', memberIds: [member.id],
    }) })]);
    expect(await rpcError(service.updateWorkOrder(order.id, order.version, { location }, edit))).toMatchObject({ statusCode: 409 });
  });

  it('devam eden ve kapalı işlerde gerekçe ister, kapalı konumu yalnızca yöneticiye açar', async () => {
    const location = { lat: 41.038, lng: 28.987 };
    const planner = { actorId: accountId, role: 'PLANNER', locationOnly: true };
    const ongoing = await createWorkOrder(WorkOrderStatus.IN_PROGRESS);
    expect(await rpcError(service.updateWorkOrder(ongoing.id, ongoing.version, { location }, planner)))
      .toMatchObject({ statusCode: 400 });
    const closed = await createWorkOrder(WorkOrderStatus.COMPLETED);
    expect(await rpcError(service.updateWorkOrder(closed.id, closed.version, { location }, planner)))
      .toMatchObject({ statusCode: 409 });
    await expect(service.updateWorkOrder(closed.id, closed.version, { location }, {
      ...planner, role: 'ADMIN', reason: 'Saha adresi doğrulandı',
    })).resolves.toMatchObject({ status: WorkOrderStatus.COMPLETED, location });
    expect(await entries()).toHaveLength(0);
  });

  it('her başarılı güncellemede version tam olarak bir artar ve yanıtta döner', async () => {
    const wo = await createWorkOrder();
    expect(wo.version).toBe(1);

    const first = await service.updateWorkOrder(wo.id, 1, { title: 'Birinci' });
    expect(first.version).toBe(2);

    const second = await service.updateWorkOrder(wo.id, 2, { title: 'İkinci' });
    expect(second.version).toBe(3);
    expect(second.title).toBe('İkinci');

    expect((await reload(wo.id)).version).toBe(3);
  });

  it('konumu doğru sırada ve altı ondalıkla kaydeder, null ile kaldırır', async () => {
    const wo = await createWorkOrder();
    const taksim = await service.updateWorkOrder(wo.id, wo.version, {
      location: { lat: 41.037, lng: 28.9857 },
      address: 'Taksim Meydanı',
    });
    const [point] = await db.query(
      `SELECT ST_AsText(location::geometry) AS point FROM "${schema}".work_order WHERE id = $1`,
      [wo.id],
    );
    expect(point.point).toBe('POINT(28.9857 41.037)');
    expect(taksim.location).toEqual({ lat: 41.037, lng: 28.9857 });

    const rounded = await service.updateWorkOrder(wo.id, taksim.version, {
      location: { lat: 41.12345678, lng: 29 },
    });
    expect(rounded.location).toEqual({ lat: 41.123457, lng: 29 });
    expect(rounded.address).toBe('Taksim Meydanı');

    await service.updateWorkOrder(wo.id, rounded.version, { location: null });
    expect(await service.findOneWorkOrder(wo.id)).toMatchObject({
      location: null,
      address: 'Taksim Meydanı',
    });
  });

  it('eski version ile güncelleme 409 alır ve diğer planlamacının işini ezmez', async () => {
    const wo = await createWorkOrder();

    // İki planlamacı da kaydı version=1 iken okudu. A önce kaydetti.
    await service.updateWorkOrder(wo.id, 1, { title: 'Planlamacı A' });

    // hâlâ version=1 ile gönderiyor
    const error = await rpcError(service.updateWorkOrder(wo.id, 1, { title: 'Planlamacı B' }));
    expect(error).toEqual({ statusCode: 409, message: WORK_ORDER_VERSION_CONFLICT_MESSAGE });

    const current = await reload(wo.id);
    expect(current.title).toBe('Planlamacı A');
    expect(current.version).toBe(2);
  });

  it('aynı version ile eşzamanlı iki güncellemeden yalnızca biri başarılı olur', async () => {
    const wo = await createWorkOrder();

    const results = await Promise.allSettled([
      service.updateWorkOrder(wo.id, 1, { title: 'Eşzamanlı A' }),
      service.updateWorkOrder(wo.id, 1, { title: 'Eşzamanlı B' }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as RpcException).getError()).toMatchObject({ statusCode: 409 });

    const current = await reload(wo.id);
    expect(current.version).toBe(2);
    expect(current.title).toBe((fulfilled[0] as PromiseFulfilledResult<WorkOrder>).value.title);
  });

  it('olmayan iş emri için 404 döner (409 değil)', async () => {
    const error = await rpcError(service.updateWorkOrder(999999, 1, { title: 'Yok' }));
    expect(error.statusCode).toBe(404);
  });

  it('durum değişikliği de version artırır', async () => {
    const wo = await createWorkOrder();

    const result = await service.changeWorkOrderStatus(
      wo.id, WorkOrderStatus.CANCELLED, null, 'Gerek kalmadı', accountId, 'ADMIN', 1,
    );

    expect(result.status).toBe(WorkOrderStatus.CANCELLED);
    expect(result.version).toBe(2);
  });

  it('eski version ile durum değişikliği 409 alır ve geçmiş kaydı yazılmaz', async () => {
    const wo = await createWorkOrder();
    await service.updateWorkOrder(wo.id, 1, { title: 'Araya giren değişiklik' });

    const error = await rpcError(
      service.changeWorkOrderStatus(wo.id, WorkOrderStatus.CANCELLED, null, 'İptal', accountId, 'ADMIN', 1),
    );
    expect(error).toEqual({ statusCode: 409, message: WORK_ORDER_VERSION_CONFLICT_MESSAGE });

    const current = await reload(wo.id);
    expect(current.status).toBe(WorkOrderStatus.OPEN);
    expect(current.version).toBe(2);
    expect(await db.getRepository(WorkOrderStatusHistory).countBy({ workOrderId: wo.id })).toBe(0);
  });

  describe('olay yayını (B22)', () => {
    let teamId: number;
    let activeIds: number[];

    beforeAll(async () => {
      const team = await db.getRepository(Team).save({ name: 'Olay Ekibi' });
      teamId = team.id;
      const users = await db.getRepository(WorkforceUser).save([
        { firstname: 'Ada', lastname: 'Yılmaz', registrationNumber: 'EV-001', teamId, isActive: true },
        { firstname: 'Ali', lastname: 'Demir', registrationNumber: 'EV-002', teamId, isActive: true },
        { firstname: 'Pasif', lastname: 'Üye', registrationNumber: 'EV-003', teamId, isActive: false },
      ]);
      activeIds = users.filter((u) => u.isActive).map((u) => u.id);
    });

    const createThroughService = (teamId?: number) => service.createWorkOrder({
      code: `IE-CREATE-${++seq}`,
      title: 'Yeni saha işi',
      priority: WorkOrderPriority.MEDIUM,
      dueAt: future,
      createdById: accountId,
      teamId,
    });

    it('ekip seçilirse ilk kayıt ASSIGNED olur ve aktif üyelere atama olayı yazılır', async () => {
      const created = await createThroughService(teamId);

      expect(created).toMatchObject({ status: WorkOrderStatus.ASSIGNED, teamId, version: 1 });
      expect(await db.getRepository(WorkOrderStatusHistory).findBy({ workOrderId: created.id })).toMatchObject([
        { fromStatus: null, toStatus: WorkOrderStatus.ASSIGNED, teamId, changedById: accountId },
      ]);
      const [assigned] = (await entries()).map(({ payload }) => payload);
      expect(assigned).toMatchObject({
        eventType: WORK_ORDER_ASSIGNED,
        workOrder: { id: created.id, code: created.code, version: 1 },
        team: { id: teamId },
        assignedById: accountId,
      });
      expect(assigned.eventType === WORK_ORDER_ASSIGNED && assigned.members.map((member) => member.id)).toEqual(activeIds);
      expect(await entries()).toHaveLength(1);
    });

    it('ekipsiz ilk kayıt OPEN olur ve atama olayı yazılmaz', async () => {
      const created = await createThroughService();

      expect(created).toMatchObject({ status: WorkOrderStatus.OPEN, teamId: null, version: 1 });
      expect(await db.getRepository(WorkOrderStatusHistory).findBy({ workOrderId: created.id })).toMatchObject([
        { fromStatus: null, toStatus: WorkOrderStatus.OPEN, teamId: null },
      ]);
      expect(await entries()).toHaveLength(0);
    });

    it('pasif veya aktif üyesiz ekip seçilirse iş emri oluşmaz', async () => {
      const [inactive, empty] = await db.getRepository(Team).save([
        { name: 'Pasif atama ekibi', isActive: false },
        { name: 'Üyesiz atama ekibi' },
      ]);
      const count = await db.getRepository(WorkOrder).count();

      expect(await rpcError(createThroughService(inactive.id))).toMatchObject({ statusCode: 409 });
      expect(await rpcError(createThroughService(empty.id))).toMatchObject({ statusCode: 409 });
      expect(await db.getRepository(WorkOrder).count()).toBe(count);
      expect(await entries()).toHaveLength(0);
    });

    it('atama olayı kaydedilemezse iş emri ve geçmiş kaydı geri alınır', async () => {
      const count = await db.getRepository(WorkOrder).count();
      const historyCount = await db.getRepository(WorkOrderStatusHistory).count();
      const enqueue = outbox.enqueue.bind(outbox);
      const spy = jest.spyOn(outbox, 'enqueue').mockImplementationOnce(async (manager, events) => {
        await enqueue(manager, events);
        throw new Error('outbox yazımı başarısız');
      });

      try {
        await expect(createThroughService(teamId)).rejects.toThrow('outbox yazımı başarısız');
      } finally {
        spy.mockRestore();
      }

      expect(await db.getRepository(WorkOrder).count()).toBe(count);
      expect(await db.getRepository(WorkOrderStatusHistory).count()).toBe(historyCount);
      expect(await entries()).toHaveLength(0);
    });

    it('ASSIGNED geçişiyle birlikte aktif üyeleri içeren iki olay outbox’a yazılır', async () => {
      const wo = await createWorkOrder();

      await service.changeWorkOrderStatus(wo.id, WorkOrderStatus.ASSIGNED, teamId, null, accountId, 'ADMIN', 1);

      expect(publishOne).not.toHaveBeenCalled();
      const [changed, assigned] = (await entries()).map(({ payload }) => payload);
      expect(changed.eventId).not.toBe(assigned.eventId);
      expect(changed).toMatchObject({
        eventType: WORK_ORDER_STATUS_CHANGED,
        workOrder: { id: wo.id, code: wo.code, version: 2 },
        fromStatus: WorkOrderStatus.OPEN,
        toStatus: WorkOrderStatus.ASSIGNED,
        teamId,
        changedById: accountId,
      });
      expect(assigned).toMatchObject({
        eventType: WORK_ORDER_ASSIGNED,
        team: { id: teamId, name: 'Olay Ekibi' },
        assignedById: accountId,
      });
      expect(assigned.eventType === WORK_ORDER_ASSIGNED && assigned.members.map((m) => m.id)).toEqual(activeIds);
    });

    it.each([
      [WorkOrderStatus.OPEN, WorkOrderStatus.CANCELLED, 'İptal'],
      [WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.COMPLETED, null],
    ])('%s → %s kapanışında malzeme olayı da kaydedilir', async (from, to, reason) => {
      const wo = await createWorkOrder(from);
      await service.changeWorkOrderStatus(wo.id, to, null, reason, accountId, 'ADMIN', 1);
      const [changed, materials] = (await entries()).map(({ payload }) => payload);
      expect(changed.eventType).toBe(WORK_ORDER_STATUS_CHANGED);
      expect(materials).toMatchObject({
        eventType: 'workOrderMaterialsChanged', reason: 'CLOSED', status: to,
        workOrder: { id: wo.id, version: 2 },
      });
    });

    it('broker hatasından sonra yeni yayıncı aynı olayı yeniden gönderir', async () => {
      const wo = await createWorkOrder(WorkOrderStatus.ASSIGNED);
      await service.changeWorkOrderStatus(wo.id, WorkOrderStatus.OPEN, null, null, accountId, 'ADMIN', 1);
      const [entry] = await entries();

      publishOne.mockResolvedValueOnce(false);
      await outbox.flush();
      expect(publishOne).toHaveBeenCalledWith(entry.payload);
      expect(await entries()).toEqual([expect.objectContaining({ id: entry.id, payload: entry.payload })]);

      await outbox.flush();
      expect(publishOne).toHaveBeenCalledTimes(1);

      await db.getRepository(OutboxEvent).update(entry.id, { availableAt: new Date(0) });
      const restarted = new WorkOrderOutbox(db, new CorrelationContextService(), { publishOne } as unknown as WorkOrderEventsPublisher);
      publishOne.mockResolvedValueOnce(true);
      await restarted.flush();
      expect(publishOne).toHaveBeenNthCalledWith(2, entry.payload);
      expect(await entries()).toEqual([]);
    });

    it('iki yayıncı aynı outbox satırını eşzamanlı göndermez', async () => {
      const wo = await createWorkOrder(WorkOrderStatus.ASSIGNED);
      await service.changeWorkOrderStatus(wo.id, WorkOrderStatus.OPEN, null, null, accountId, 'ADMIN', 1);

      const secondPublisher = jest.fn().mockResolvedValue(true);
      const secondOutbox = new WorkOrderOutbox(db, new CorrelationContextService(), {
        publishOne: secondPublisher,
      } as unknown as WorkOrderEventsPublisher);

      publishOne.mockImplementationOnce(async () => {
        await secondOutbox.flush();
        return true;
      });
      await outbox.flush();

      expect(publishOne).toHaveBeenCalledTimes(1);
      expect(secondPublisher).not.toHaveBeenCalled();
      expect(await entries()).toEqual([]);
    });

    it('outbox yazımından sonra hata oluşursa iş emri ve olay birlikte geri alınır', async () => {
      const wo = await createWorkOrder();
      const enqueue = outbox.enqueue.bind(outbox);
      const enqueueSpy = jest.spyOn(outbox, 'enqueue').mockImplementationOnce(async (manager, events) => {
        await enqueue(manager, events);
        throw new Error('transaction failed after enqueue');
      });
      try {
        await expect(
          service.changeWorkOrderStatus(wo.id, WorkOrderStatus.CANCELLED, null, 'İptal', accountId, 'ADMIN', 1),
        ).rejects.toThrow('transaction failed after enqueue');
      } finally {
        enqueueSpy.mockRestore();
      }

      expect(await entries()).toEqual([]);
      expect((await reload(wo.id)).status).toBe(WorkOrderStatus.OPEN);
    });

    it('geri alınan işlem için olay yayınlanmaz', async () => {
      const wo = await createWorkOrder();

      // Olmayan hesap id'si geçmiş kaydında FK hatası verir → tüm transaction rollback
      await expect(
        service.changeWorkOrderStatus(wo.id, WorkOrderStatus.ASSIGNED, teamId, null, 999999, 'ADMIN', 1),
      ).rejects.toThrow();

      expect(await entries()).toEqual([]);
      const current = await reload(wo.id);
      expect(current.status).toBe(WorkOrderStatus.OPEN);
      expect(current.teamId).toBeNull();
    });

    it('iş kuralı hatasında (409) olay yayınlanmaz', async () => {
      const wo = await createWorkOrder();

      await rpcError(service.changeWorkOrderStatus(wo.id, WorkOrderStatus.COMPLETED, null, null, accountId, 'ADMIN', 1));

      expect(await entries()).toEqual([]);
    });
  });
});
