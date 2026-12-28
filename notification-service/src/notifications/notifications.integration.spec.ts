import { randomUUID } from 'node:crypto';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { RmqContext } from '@nestjs/microservices';
import { Logger } from '@nestjs/common';
import { WORK_ORDER_ASSIGNED, WORK_ORDER_COMMENTED, WORK_ORDER_OVERDUE, WorkOrderAssignedEvent, WorkOrderCommentedEvent, WorkOrderOverdueEvent } from '../common/events/work-order-events';
import { NotificationsController } from './notifications.controller';
import { Notification, NotificationType } from './entities/notification.entity';
import { NotificationEventsController } from './notification-events.controller';
import { NotificationsService } from './notifications.service';

const assignedEvent = (overrides: Partial<WorkOrderAssignedEvent> = {}): WorkOrderAssignedEvent => ({
  eventId: randomUUID(),
  eventType: WORK_ORDER_ASSIGNED,
  eventVersion: 1,
  occurredAt: new Date().toISOString(),
  correlationId: 'test-correlation',
  workOrder: { id: 1, code: 'IE-0001', title: 'Arıza', version: 2, priority: 'HIGH', dueAt: new Date().toISOString() },
  team: { id: 3, name: 'Saha Ekibi' },
  members: [
    { id: 11, firstname: 'Ada', lastname: 'Yılmaz' },
    { id: 12, firstname: 'Ali', lastname: 'Demir' },
  ],
  assignedById: 1,
  ...overrides,
});

const rmqContext = () => {
  const channel = { ack: jest.fn(), nack: jest.fn() };
  const message = { content: Buffer.from('') };
  return { channel, context: new RmqContext([message, channel, WORK_ORDER_ASSIGNED]) };
};

const overdueEvent = (overrides: Partial<WorkOrderOverdueEvent> = {}): WorkOrderOverdueEvent => ({
  eventId: randomUUID(),
  eventType: WORK_ORDER_OVERDUE,
  eventVersion: 1,
  occurredAt: new Date().toISOString(),
  correlationId: 'overdue-check-test',
  workOrder: { id: 9, code: 'IE-0009', title: 'Pompa arızası', version: 2, priority: 'HIGH', status: 'ASSIGNED', dueAt: '2026-11-24T09:00:00.000Z' },
  team: { id: 3, name: 'Saha Ekibi' },
  members: [
    { id: 31, firstname: 'Ada', lastname: 'Yılmaz' },
    { id: 32, firstname: 'Ali', lastname: 'Demir' },
  ],
  ...overrides,
});

const commentedEvent = (authorId: number): WorkOrderCommentedEvent => ({
  eventId: randomUUID(),
  eventType: WORK_ORDER_COMMENTED,
  eventVersion: 1,
  occurredAt: '2026-12-10T07:00:00.000Z',
  correlationId: 'work-order-comment-test',
  workOrder: { id: 9, code: 'IE-0009', title: 'Pompa arızası', version: 2 },
  commentId: 10,
  authorId,
  authorName: 'planlamaci',
  creatorAccountId: 42,
});

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('Bildirim idempotency (PostgreSQL entegrasyon)', () => {
  let db: DataSource;
  let service: NotificationsService;
  const schema = `notification_test_${process.pid}_${Date.now()}`;

  const countFor = (eventId: string) => db.getRepository(Notification).countBy({ eventId });

  beforeAll(async () => {
    const table = getMetadataArgsStorage().tables.find((t) => t.target === Notification)!;
    const originalSchema = table.schema;
    table.schema = schema;
    try {
      db = await new DataSource({
        type: 'postgres',
        url:
          process.env.NOTIFICATIONS_TEST_DATABASE_URL ??
          'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities: [Notification],
        namingStrategy: new SnakeNamingStrategy(),
      }).initialize();
    } finally {
      table.schema = originalSchema;
    }
    await db.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await db.synchronize();
    service = new NotificationsService(db.getRepository(Notification));
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it('süre doldu olayını talebe bağlı tek hesap bildirimi olarak kaydeder', async () => {
    const event = {
      eventId: randomUUID(), eventType: 'leaveExpired', leaveId: 29,
      recipientAccountIds: [10003], body: 'İzin talebi karara bağlanmadan süresi doldu',
    };
    const controller = new NotificationEventsController(service);
    await controller.onLeaveExpired(event, rmqContext().context);
    await controller.onLeaveExpired(event, rmqContext().context);
    expect(await db.getRepository(Notification).findBy({ eventId: event.eventId })).toEqual([
      expect.objectContaining({
        accountId: 10003, type: NotificationType.LEAVE_EXPIRED,
        entityType: 'LEAVE_REQUEST', entityId: 29, body: event.body,
      }),
    ]);
  });

  it('izin olayını yalnızca hedef hesaplara, alıcı başına bir kez teslim eder', async () => {
    const event = {
      eventId: randomUUID(), eventType: 'leaveRequested', leaveId: 14,
      recipientAccountIds: [10001, 10002], body: 'Yeni izin talebi: Ayşe Yılmaz, 3,5 iş günü',
    };
    const controller = new NotificationEventsController(service);
    const first = rmqContext();
    const repeat = rmqContext();
    await controller.onLeaveRequested(event, first.context);
    await controller.onLeaveRequested(event, repeat.context);
    expect(first.channel.ack).toHaveBeenCalledTimes(1);
    expect(repeat.channel.ack).toHaveBeenCalledTimes(1);
    const rows = await db.getRepository(Notification).find({
      where: { eventId: event.eventId }, order: { accountId: 'ASC' },
    });
    expect(rows).toEqual([10001, 10002].map((accountId) => expect.objectContaining({
      accountId, workforceUserId: null, type: NotificationType.LEAVE_REQUESTED,
      entityType: 'LEAVE_REQUEST', entityId: event.leaveId, body: event.body,
    })));
  });

  it('yorum olayı tekrar teslim edilse de yalnızca iş emrinin sahibine bir hesap bildirimi oluşturur', async () => {
    const event = commentedEvent(5);
    const controller = new NotificationEventsController(service);
    const first = rmqContext();
    const replay = rmqContext();
    await controller.onWorkOrderCommented(event, first.context);
    await controller.onWorkOrderCommented(event, replay.context);

    expect(first.channel.ack).toHaveBeenCalledTimes(1);
    expect(replay.channel.ack).toHaveBeenCalledTimes(1);
    const rows = await db.getRepository(Notification).findBy({ eventId: event.eventId });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      accountId: 42, workforceUserId: null, type: NotificationType.WORK_ORDER_COMMENTED,
      entityType: 'WORK_ORDER', entityId: event.workOrder.id,
    });
  });

  it('kendi iş emrine yorum yazan hesaba bildirim oluşturmaz', async () => {
    const event = commentedEvent(42);
    const { channel, context } = rmqContext();
    await new NotificationEventsController(service).onWorkOrderCommented(event, context);

    expect(channel.ack).toHaveBeenCalledTimes(1);
    expect(await countFor(event.eventId)).toBe(0);
  });

  it('konum değişikliğinin tekrar tesliminde ekip üyelerine mükerrer bildirim yazmaz', async () => {
    const assigned = assignedEvent();
    const event = {
      eventId: assigned.eventId,
      eventType: 'workOrderLocationChanged',
      workOrder: assigned.workOrder,
      memberIds: [11, 12],
    };
    const controller = new NotificationEventsController(service);
    const first = rmqContext();
    const replay = rmqContext();
    await controller.onWorkOrderLocationChanged(event, first.context);
    await controller.onWorkOrderLocationChanged(event, replay.context);

    expect(first.channel.ack).toHaveBeenCalledTimes(1);
    expect(replay.channel.ack).toHaveBeenCalledTimes(1);
    const rows = await db.getRepository(Notification).find({
      where: { eventId: event.eventId }, order: { workforceUserId: 'ASC' },
    });
    expect(rows).toEqual([11, 12].map((workforceUserId) => expect.objectContaining({
      workforceUserId, type: NotificationType.WORK_ORDER_LOCATION_CHANGED,
      entityType: 'WORK_ORDER', entityId: event.workOrder.id,
    })));
  });

  it('ekibin her üyesi için bir bildirim oluşturur', async () => {
    const event = assignedEvent();

    await expect(service.createForWorkOrderAssigned(event)).resolves.toEqual({ created: 2, duplicate: 0 });

    const rows = await db.getRepository(Notification).find({ where: { eventId: event.eventId }, order: { workforceUserId: 'ASC' } });
    expect(rows.map((r) => r.workforceUserId)).toEqual([11, 12]);
    expect(rows[0]).toMatchObject({ type: 'WORK_ORDER_ASSIGNED', title: 'Ekibinize iş emri atandı: IE-0001' });
  });

  it('aynı eventId ikinci kez gelirse yeni bildirim oluşturulmaz', async () => {
    const event = assignedEvent();

    await service.createForWorkOrderAssigned(event);
    await expect(service.createForWorkOrderAssigned(event)).resolves.toEqual({ created: 0, duplicate: 2 });

    expect(await countFor(event.eventId)).toBe(2);
  });

  it('aynı olay eşzamanlı iki kez işlense de bildirimler bir kez oluşur', async () => {
    const event = assignedEvent();

    const results = await Promise.all([
      service.createForWorkOrderAssigned(event),
      service.createForWorkOrderAssigned(event),
    ]);

    expect(results.reduce((sum, r) => sum + r.created, 0)).toBe(2);
    expect(await countFor(event.eventId)).toBe(2);
  });

  it('kuyruktan aynı mesaj iki kez teslim edilirse ikisi de ack\'lenir, bildirim bir kez yazılır', async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const controller = new NotificationEventsController(service);
    const event = assignedEvent();
    const first = rmqContext();
    const redelivery = rmqContext();

    await controller.onWorkOrderAssigned(event, first.context);
    await controller.onWorkOrderAssigned(event, redelivery.context);

    expect(first.channel.ack).toHaveBeenCalledTimes(1);
    expect(redelivery.channel.ack).toHaveBeenCalledTimes(1);
    expect(redelivery.channel.nack).not.toHaveBeenCalled();
    expect(await countFor(event.eventId)).toBe(2);
    jest.restoreAllMocks();
  });

  it('farklı eventId ile gelen yeni atama yeni bildirim üretir', async () => {
    const members = [{ id: 21, firstname: 'Can', lastname: 'Kaya' }];

    await service.createForWorkOrderAssigned(assignedEvent({ members }));
    await service.createForWorkOrderAssigned(assignedEvent({ members }));

    expect(await db.getRepository(Notification).countBy({ workforceUserId: 21 })).toBe(2);
  });

  it('gecikme olayı ekibin her üyesine "İş emri gecikti" bildirimi yazar (saat İstanbul saatiyle)', async () => {
    const event = overdueEvent();

    await expect(service.createForWorkOrderOverdue(event)).resolves.toEqual({ created: 2, duplicate: 0 });

    const rows = await db.getRepository(Notification).find({ where: { eventId: event.eventId }, order: { workforceUserId: 'ASC' } });
    expect(rows.map((r) => r.workforceUserId)).toEqual([31, 32]);
    expect(rows[0]).toMatchObject({
      type: 'WORK_ORDER_OVERDUE',
      title: 'İş emri gecikti: IE-0009',
      body: '"Pompa arızası" iş emrinin bitiş zamanı (24.11.2026 12:00) geçti.',
    });
  });

  it('aynı gecikme olayı tekrar gelirse (yayıncının yeniden denemesi) bildirim bir kez oluşur', async () => {
    const event = overdueEvent();

    await service.createForWorkOrderOverdue(event);
    await expect(service.createForWorkOrderOverdue(event)).resolves.toEqual({ created: 0, duplicate: 2 });

    expect(await countFor(event.eventId)).toBe(2);
  });

  it('ekipsiz geciken iş emri için bildirim yazılmaz', async () => {
    const event = overdueEvent({ team: null, members: [] });

    await expect(service.createForWorkOrderOverdue(event)).resolves.toEqual({ created: 0, duplicate: 0 });
    expect(await countFor(event.eventId)).toBe(0);
  });

  it('aynı gecikme olayı hesabı ve personeli birer kez bilgilendirir', async () => {
    const event = overdueEvent({ recipientAccountIds: [31, 31] });
    const results = await Promise.all([
      service.createForWorkOrderOverdue(event),
      service.createForWorkOrderOverdue(event),
    ]);
    expect(results.map(({ created }) => created).sort()).toEqual([0, 3]);

    const personal = await service.findByAccount(31, false, 1);
    expect(personal.items).toEqual([expect.objectContaining({
      title: 'IE-0009 gecikti', entityType: 'WORK_ORDER', entityId: 9, readAt: null,
    })]);
    expect(await service.findByWorkforceUser(31)).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventId: event.eventId, accountId: null, title: 'İş emri gecikti: IE-0009' }),
    ]));
  });

  it('iş emrinin bildirimlerini olay başına tek satırda, alıcı sayısıyla ve yeniden eskiye döner', async () => {
    const workOrder = { id: 4242, code: 'IE-4242', title: 'Hat bakımı', version: 1, priority: 'HIGH' as const };
    const assigned = assignedEvent({ workOrder: { ...workOrder, dueAt: new Date().toISOString() } });
    const overdue = overdueEvent({
      workOrder: { ...workOrder, status: 'ASSIGNED', dueAt: '2026-11-24T09:00:00.000Z' },
      recipientAccountIds: [77],
    });
    await service.createForWorkOrderAssigned(assigned);
    await service.createForWorkOrderOverdue(overdue);
    await service.createForWorkOrderAssigned(assignedEvent()); // başka iş emri

    const rows = await service.findByWorkOrder(4242);

    expect(rows).toEqual([
      expect.objectContaining({ eventId: overdue.eventId, type: 'WORK_ORDER_OVERDUE', recipientCount: 3 }),
      expect.objectContaining({
        eventId: assigned.eventId, type: 'WORK_ORDER_ASSIGNED', recipientCount: 2,
        title: 'Ekibinize iş emri atandı: IE-4242',
      }),
    ]);
    expect(await service.findByWorkOrder(4243)).toEqual([]);
  });

  it('ekipsiz iş emri oluşturan hesaba bildirim gider ve okuma işlemleri hesapla sınırlıdır', async () => {
    const controller = new NotificationsController(service);
    const owner = 101;
    const other = 102;
    await service.createForWorkOrderOverdue(overdueEvent({
      team: null, members: [], recipientAccountIds: [owner, other],
    }));
    const { items: [notification], total } = await controller.findAccountNotifications({
      accountId: owner, unreadOnly: true, page: 1,
    });
    expect(total).toBe(1);
    expect(notification.accountId).toBe(owner);
    await expect(controller.countUnread({ accountId: owner })).resolves.toEqual({ count: 1 });

    const missing = { statusCode: 404, message: 'Bildirim bulunamadı' };
    await expect(controller.markRead({ accountId: other, id: notification.id }))
      .rejects.toMatchObject({ error: missing });
    await expect(controller.markRead({ accountId: owner, id: 2_147_483_647 }))
      .rejects.toMatchObject({ error: missing });
    await expect(controller.markAllRead({ accountId: other })).resolves.toEqual({ updated: 1 });
    await expect(controller.markAllRead({ accountId: other })).resolves.toEqual({ updated: 0 });
    await expect(controller.countUnread({ accountId: owner })).resolves.toEqual({ count: 1 });

    const first = await controller.markRead({ accountId: owner, id: notification.id });
    expect(first.readAt).toBeInstanceOf(Date);
    await expect(controller.markRead({ accountId: owner, id: notification.id })).resolves.toEqual(first);
    await expect(controller.countUnread({ accountId: owner })).resolves.toEqual({ count: 0 });
  });

  it('sayfalar yeniden eskiye sıralanır ve eşit zamanlarda ID ile ayrılır', async () => {
    const repository = db.getRepository(Notification);
    const accountId = 103;
    const createdAt = new Date('2026-12-02T00:00:00Z');
    const rows = await repository.save(Array.from({ length: 11 }, () => ({
      eventId: randomUUID(), accountId, type: NotificationType.WORK_ORDER_OVERDUE,
      title: 'Gecikme', body: 'Bitiş zamanı geçti', createdAt,
    })));
    const firstPage = await service.findByAccount(accountId, false, 1);
    const secondPage = await service.findByAccount(accountId, false, 2);
    expect(firstPage.total).toBe(11);
    expect(firstPage.items.map(({ id }) => id)).toEqual(rows.slice(1).reverse().map(({ id }) => id));
    expect(secondPage.items.map(({ id }) => id)).toEqual([rows[0].id]);
  });

  it('temizlik yalnızca 90 günden eski okunmuş bildirimleri siler', async () => {
    const now = new Date('2026-12-02T03:00:00+03:00');
    const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const repository = db.getRepository(Notification);
    const rows = await repository.save([
      { createdAt: daysAgo(100), readAt: now },
      { createdAt: daysAgo(200), readAt: null },
      { createdAt: new Date('2026-09-03T03:00:00+03:00'), readAt: now },
    ].map((row) => ({
      ...row, eventId: randomUUID(), accountId: 104, type: NotificationType.WORK_ORDER_OVERDUE,
      title: 'Gecikme', body: 'Bitiş zamanı geçti',
    })));

    await expect(service.purgeOldNotifications(now)).resolves.toBe(1);
    const { items } = await service.findByAccount(104, false, 1);
    expect(items.map(({ id }) => id)).toEqual([rows[2].id, rows[1].id]);
    await expect(service.purgeOldNotifications(now)).resolves.toBe(0);
  });

});
