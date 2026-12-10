import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RpcException } from '@nestjs/microservices';
import { mkdir, mkdtemp, readdir, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { AccountRole } from '../account/entities/account-role.enum';
import { Account } from '../account/entities/account.entity';
import { CorrelationContextService, type Actor } from '../common/correlation/correlation-context.service';
import type { WorkforceEnv } from '../config/env.validation';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { WorkOrderAttachment } from './entities/work-order-attachment.entity';
import { WorkOrder } from './entities/work-order.entity';
import { WorkOrderAttachmentsController } from './work-order-attachments.controller';
import { WorkOrderAttachmentsService } from './work-order-attachments.service';

async function expectStatus(promise: Promise<unknown>, statusCode: number, message?: string) {
  const error: unknown = await promise.catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(RpcException);
  expect((error as RpcException).getError()).toMatchObject({ statusCode, ...(message && { message }) });
}

describe('İş emri dosya ekleri (PostgreSQL ve disk)', () => {
  const schema = `work_order_attachment_test_${process.pid}_${Date.now()}`;
  let db: DataSource;
  let tempDirectory: string;
  let directory: string;
  const correlation = new CorrelationContextService();
  let controller: WorkOrderAttachmentsController;
  let order: WorkOrder;
  let otherOrder: WorkOrder;
  let uploader: Actor;
  let another: Actor;
  let admin: Actor;
  const png = Buffer.from('89504e470d0a1a0a', 'hex');

  beforeAll(async () => {
    const entities = [Account, Team, WorkforceUser, WorkOrder, WorkOrderAttachment];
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
    await db.query(`
      ALTER TABLE "${schema}".work_order_attachment ADD CHECK (original_name <> 'fail.png')
    `);

    const createActor = async (username: string, role: AccountRole): Promise<Actor> => {
      const { id } = await db.getRepository(Account).save({ username, role, passwordHash: 'test' });
      return { id, username, role };
    };
    uploader = await createActor('yukleyen', AccountRole.PLANNER);
    another = await createActor('diger', AccountRole.PLANNER);
    admin = await createActor('yonetici', AccountRole.ADMIN);
    const orders = db.getRepository(WorkOrder);
    const details = { title: 'Bakım', createdById: uploader.id, dueAt: new Date('2026-12-20T12:00:00Z') };
    order = await orders.save({ code: 'IE-EK-1', ...details });
    otherOrder = await orders.save({ code: 'IE-EK-2', ...details });
    tempDirectory = await mkdtemp(join(tmpdir(), 'wfm-attachments-'));
    directory = join(tempDirectory, 'uploads');
    controller = new WorkOrderAttachmentsController(new WorkOrderAttachmentsService(db), correlation, new ConfigService<WorkforceEnv, true>({
      WORK_ORDER_ATTACHMENTS_DIR: directory,
    }));
  });

  beforeEach(async () => {
    await db.getRepository(WorkOrderAttachment).clear();
    await rm(directory, { recursive: true, force: true });
    await controller.onModuleInit();
  });

  afterAll(async () => {
    if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  const asActor = <T>(actor: Actor, run: () => T): T =>
    correlation.run({ actor, correlationId: 'attachment-test', startedAt: 0 }, run);

  const upload = (originalName = 'belge.png') => asActor(uploader, () => controller.create({
    workOrderId: order.id, mimeType: 'image/png', originalName, contentBase64: png.toString('base64'),
  }));

  const remove = (workOrderId: number, attachmentId: number, actor: Actor) =>
    asActor(actor, () => controller.remove({ workOrderId, attachmentId }));

  it('orijinal adı saklar ve diske yalnızca UUID adlı dosya yazar', async () => {
    const originalName = '../../etc/passwd.png';
    const item = await upload(originalName);
    expect(item).toMatchObject({ originalName, uploadedById: uploader.id, sizeBytes: png.length });
    expect(item).not.toHaveProperty('storedName');
    const [storedName, ...rest] = await readdir(directory);
    expect(storedName).toMatch(/^[0-9a-f-]{36}$/);
    expect(rest).toHaveLength(0);
    expect(await readdir(tempDirectory)).toEqual(['uploads']);
    expect(await readFile(join(directory, storedName))).toEqual(png);
    await expect(controller.list({ workOrderId: order.id })).resolves.toMatchObject([{ id: item.id, mimeType: 'image/png' }]);
    await expect(controller.download({ workOrderId: order.id, attachmentId: item.id })).resolves.toEqual({
      originalName, mimeType: 'image/png', contentBase64: png.toString('base64'),
    });
  });

  it('gerçek veritabanı yazma hatasında diske yazılan dosya geri alınır', async () => {
    await expect(upload('fail.png')).rejects.toMatchObject({ code: '23514' });
    expect(await readdir(directory)).toEqual([]);
    await expect(controller.list({ workOrderId: order.id })).resolves.toEqual([]);
  });

  it('iki eşzamanlı yükleme 10 ek sınırını aşamaz', async () => {
    for (let index = 0; index < 9; index++) await upload();
    const results = await Promise.allSettled([upload(), upload()]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(({ status }) => status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(RpcException);
    expect((rejected.reason as RpcException).getError()).toMatchObject({
      statusCode: 409, message: 'Bir iş emrine en fazla 10 dosya eklenebilir',
    });
    expect(await controller.list({ workOrderId: order.id })).toHaveLength(10);
    expect(await readdir(directory)).toHaveLength(10);
  });

  it('yanlış iş emrinden erişime 404, başka planner silmek isterse 403 döner', async () => {
    const item = await upload();
    await expectStatus(controller.download({ workOrderId: otherOrder.id, attachmentId: item.id }), 404);
    await expectStatus(remove(otherOrder.id, item.id, admin), 404);
    await expectStatus(remove(order.id, item.id, another), 403);
    expect(await readdir(directory)).toHaveLength(1);
  });

  it('yükleyen ve admin silebilir, kayıt ve disk dosyası kaldırılır', async () => {
    const own = await upload();
    const byAdmin = await upload();
    await expect(remove(order.id, own.id, uploader)).resolves.toBeNull();
    await expect(remove(order.id, byAdmin.id, admin)).resolves.toBeNull();
    await expect(controller.list({ workOrderId: order.id })).resolves.toEqual([]);
    expect(await readdir(directory)).toEqual([]);
  });

  it('diskten silme başarısızsa kaydı kaldırır, hata loglar ve başarılı döner', async () => {
    const item = await upload();
    const [storedName] = await readdir(directory);
    const path = join(directory, storedName);
    await unlink(path);
    await mkdir(path);
    const logger = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      await expect(remove(order.id, item.id, uploader)).resolves.toBeNull();
      await expect(controller.list({ workOrderId: order.id })).resolves.toEqual([]);
      expect(logger).toHaveBeenCalledWith(expect.stringContaining(storedName), expect.objectContaining({ code: expect.any(String) }));
    } finally {
      logger.mockRestore();
    }
  });
});
