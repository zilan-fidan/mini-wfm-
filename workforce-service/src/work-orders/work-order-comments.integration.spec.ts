import { RpcException } from '@nestjs/microservices';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { AccountRole } from '../account/entities/account-role.enum';
import { Account } from '../account/entities/account.entity';
import { Actor, CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { WorkOrderComment } from './entities/work-order-comment.entity';
import { WorkOrder } from './entities/work-order.entity';
import { WorkOrderCommentsService } from './work-order-comments.service';

const postedAt = new Date('2026-12-10T10:00:00+03:00');
const at = (time: string) => new Date(`2026-12-10T${time}+03:00`);
const conflict = 'Yorumlar yalnızca ilk 15 dakika içinde düzenlenebilir veya silinebilir';

async function expectRpcError(promise: Promise<unknown>, statusCode: number, message?: string) {
  const error: unknown = await promise.catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(RpcException);
  expect((error as RpcException).getError()).toMatchObject({ statusCode, ...(message && { message }) });
}

describe('İş emri yorumları (PostgreSQL)', () => {
  const schema = `work_order_comment_test_${process.pid}_${Date.now()}`;
  let db: DataSource;
  let service: WorkOrderCommentsService;
  let outbox: WorkOrderOutbox;
  let workOrder: WorkOrder;
  let otherWorkOrder: WorkOrder;
  let author: Actor;
  let creator: Actor;
  let admin: Actor;

  beforeAll(async () => {
    const entities = [Account, Team, WorkforceUser, WorkOrder, WorkOrderComment, OutboxEvent];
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
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();

    const createActor = async (username: string, role: AccountRole): Promise<Actor> => {
      const { id } = await db.getRepository(Account).save({ username, role, passwordHash: 'test' });
      return { id, username, role };
    };
    author = await createActor('yazar', AccountRole.PLANNER);
    creator = await createActor('is-emri-sahibi', AccountRole.PLANNER);
    admin = await createActor('yonetici', AccountRole.ADMIN);
    const orders = db.getRepository(WorkOrder);
    const details = { title: 'Bakım', createdById: creator.id, dueAt: new Date('2026-12-20T12:00:00Z') };
    workOrder = await orders.save({ code: 'IE-YORUM-1', ...details });
    otherWorkOrder = await orders.save({ code: 'IE-YORUM-2', ...details });
    const publisher = { publishOne: jest.fn().mockResolvedValue(true) } as unknown as WorkOrderEventsPublisher;
    outbox = new WorkOrderOutbox(db, new CorrelationContextService(), publisher);
    service = new WorkOrderCommentsService(db, outbox);
  });

  beforeEach(async () => {
    await db.getRepository(WorkOrderComment).clear();
    await db.getRepository(OutboxEvent).clear();
    jest.useFakeTimers({ now: postedAt, doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterEach(() => jest.useRealTimers());
  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  const post = (body = 'İlk yorum') => service.create(workOrder.id, body, author);

  it.each(['10:10:00', '10:15:00'])('yazan %s saatinde yorumunu düzenleyebilir', async (time) => {
    const comment = await post();
    expect(comment).toMatchObject({ createdAt: postedAt, updatedAt: postedAt, edited: false });
    jest.setSystemTime(at(time));
    await expect(service.update(workOrder.id, comment.id, '  Düzenlendi  ', author)).resolves.toMatchObject({
      authorName: author.username, body: 'Düzenlendi', createdAt: postedAt, edited: true,
    });
    await expect(service.list(workOrder.id, 1, 10)).resolves.toMatchObject({
      data: [{ id: comment.id, authorName: author.username, edited: true }],
    });
  });

  it('10:15:01’de silme 409 döner ve düzenleme süreyi sıfırlamaz', async () => {
    const comment = await post();
    jest.setSystemTime(at('10:10:00'));
    await service.update(workOrder.id, comment.id, 'Düzenlendi', author);
    jest.setSystemTime(at('10:15:01'));
    await expectRpcError(service.remove(workOrder.id, comment.id, author), 409, conflict);
    await expectRpcError(service.update(workOrder.id, comment.id, 'Geç', author), 409, conflict);
  });

  it('başka bir planner 10:05’te düzenleme ve silme için 403 alır', async () => {
    const comment = await post();
    jest.setSystemTime(at('10:05:00'));
    await expectRpcError(service.update(workOrder.id, comment.id, 'Başka hesap', creator), 403);
    await expectRpcError(service.remove(workOrder.id, comment.id, creator), 403);
  });

  it('admin iki gün sonra başkasının yorumunu düzenleyemez, silebilir', async () => {
    const comment = await post();
    jest.setSystemTime(new Date('2026-12-12T10:00:00+03:00'));
    await expectRpcError(service.update(workOrder.id, comment.id, 'Admin düzenlemesi', admin), 403);
    await expect(service.remove(workOrder.id, comment.id, admin)).resolves.toBeNull();
    await expect(service.list(workOrder.id, 1, 10)).resolves.toMatchObject({ total: 0, data: [] });
  });

  it('yorum kimliği doğru olsa bile farklı iş emri yolu 404 döner', async () => {
    const comment = await post();
    await expectRpcError(service.update(otherWorkOrder.id, comment.id, 'Yanlış iş emri', author), 404);
    await expectRpcError(service.remove(otherWorkOrder.id, comment.id, admin), 404);
  });

  it('kırpılmış boş gövdeyi ve 2.001 karakteri reddeder', async () => {
    await expectRpcError(post(' '), 400);
    await expectRpcError(post('ü'.repeat(2001)), 400);
    await expect(post(`  ${'ü'.repeat(2000)}  `)).resolves.toMatchObject({ body: 'ü'.repeat(2000) });
  });

  it('sayfalama eskiden yeniye ve eşit zamanlarda id sırasıyla çalışır', async () => {
    const first = await post();
    const second = await post();
    jest.setSystemTime(at('10:01:00'));
    const third = await post();
    await service.create(otherWorkOrder.id, 'Başka iş emri', author);

    await expect(service.list(workOrder.id, 1, 2)).resolves.toMatchObject({
      data: [{ id: first.id }, { id: second.id }], total: 3, page: 1, limit: 2,
    });
    await expect(service.list(workOrder.id, 2, 2)).resolves.toMatchObject({
      data: [{ id: third.id }], total: 3, page: 2, limit: 2,
    });
  });

  it('her yeni yorum için olay kaydeder, iş emri sahibinin yorumu dahil', async () => {
    const comment = await post();
    const ownComment = await service.create(workOrder.id, 'Kendi iş emrim', creator);
    const entries = await db.getRepository(OutboxEvent).find({ order: { id: 'ASC' } });
    expect(entries.map(({ payload }) => payload)).toMatchObject([
      { eventType: 'workOrderCommented', commentId: comment.id, authorId: author.id, creatorAccountId: creator.id },
      { eventType: 'workOrderCommented', commentId: ownComment.id, authorId: creator.id, creatorAccountId: creator.id },
    ]);
  });

  it('outbox kaydı başarısız olursa yorumu geri alır', async () => {
    const enqueue = jest.spyOn(outbox, 'enqueue').mockRejectedValueOnce(new Error('Outbox hatası'));
    try {
      await expect(post()).rejects.toThrow('Outbox hatası');
      await expect(service.list(workOrder.id, 1, 10)).resolves.toMatchObject({ total: 0 });
    } finally {
      enqueue.mockRestore();
    }
  });
});
