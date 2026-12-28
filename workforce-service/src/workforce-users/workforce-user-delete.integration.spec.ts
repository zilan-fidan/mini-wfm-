import { HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RpcException } from '@nestjs/microservices';
import { DataSource, getMetadataArgsStorage, QueryFailedError } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import type { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { ExpirePendingLeavesJob } from '../leaves/expire-pending-leaves.job';
import { LeaveRequest } from '../leaves/leave-request.entity';
import type { LeaveStatus } from '../leaves/leave-status';
import { LeavesController } from '../leaves/leaves.controller';
import { LeavesService } from '../leaves/leaves.service';
import { loadHolidayCalendar } from '../shifts/calc/holiday-calendar';
import { Shift } from '../shifts/entities/shift.entity';
import { ShiftsService } from '../shifts/shifts.service';
import { Team } from '../teams/entities/team.entity';
import { TEAM_INTEGRITY_MESSAGES } from '../teams/team-integrity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatusHistory } from '../work-orders/entities/work-order-status-history.entity';
import { WorkOrderPriority } from '../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { WorkforceUser } from './entities/workforce-user.entity';
import { WORKFORCE_USER_DELETE_MESSAGES, WorkforceUsersService } from './workforce-users.service';

type Outcome = { ok: true } | { ok: false; statusCode: number; message: string };

// RpcException dışındaki hatalar (FK ihlali, deadlock, 500) testi düşürür
async function outcome(promise: Promise<unknown>): Promise<Outcome> {
  try {
    await promise;
    return { ok: true };
  } catch (error) {
    if (!(error instanceof RpcException)) throw error;
    const { statusCode, message } = error.getError() as { statusCode: number; message: string };
    return { ok: false, statusCode, message };
  }
}

const OK: Outcome = { ok: true };
const conflict = (message: string): Outcome => ({ ok: false, statusCode: HttpStatus.CONFLICT, message });
const notFound: Outcome = { ok: false, statusCode: HttpStatus.NOT_FOUND, message: 'Personel bulunamadı' };
const LEAVE_STATUSES: LeaveStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'];

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('Personel silme: vardiya, izin ve son aktif üye kuralları (PostgreSQL entegrasyon)', () => {
  const schema = `workforce_user_delete_test_${process.pid}_${Date.now()}`;
  // İzin ve vardiya akışlarının "geçmiş tarih" kontrolleri için sabit an (leaves.integration.spec.ts ile aynı)
  const now = new Date('2026-10-25T09:00:00+03:00');
  const correlation = new CorrelationContextService();
  let db: DataSource;
  let people: WorkforceUsersService;
  let leaves: LeavesController;
  let shifts: ShiftsService;
  let actor: Account;
  let seq = 0;

  const createPerson = (teamId: number | null = null) => {
    seq += 1;
    return db.getRepository(WorkforceUser).save({
      firstname: `Ad${seq}`, lastname: 'Soyad', registrationNumber: `DEL-${seq}`, isActive: true, teamId,
    });
  };

  const createTeam = () => {
    seq += 1;
    return db.getRepository(Team).save({ name: `Silme Ekibi ${seq}`, isActive: true });
  };

  const insertLeave = (workforceUserId: number, status: LeaveStatus) =>
    db.getRepository(LeaveRequest).save({
      workforceUserId, type: 'ANNUAL', startDate: '2026-12-14', endDate: '2026-12-18', workdays: 5,
      reason: null, status, createdById: actor.id,
      ...(status === 'PENDING' ? {} : { decidedById: actor.id, decidedAt: now }),
    });

  const insertShift = (workforceUserId: number) =>
    db.getRepository(Shift).save({
      workforceUserId, createdById: actor.id,
      startAt: new Date('2026-11-02T08:00:00+03:00'), endAt: new Date('2026-11-02T16:00:00+03:00'),
    });

  const createOpenWorkOrder = (teamId: number) => {
    seq += 1;
    return db.getRepository(WorkOrder).save({
      code: `IE-DEL-${seq}`, title: `İş emri ${seq}`, priority: WorkOrderPriority.MEDIUM,
      status: WorkOrderStatus.ASSIGNED, teamId, dueAt: new Date('2026-12-31T12:00:00Z'), createdById: actor.id,
    });
  };

  // Gerçek akışlar: izin oluşturma (LeavesController) ve vardiya oluşturma (ShiftsService)
  const createLeave = (workforceUserId: number) => correlation.run({
    correlationId: 'workforce-user-delete', startedAt: performance.now(),
    actor: { id: actor.id, username: actor.username, role: AccountRole.ADMIN },
  }, () => leaves.create({ workforceUserId, type: 'ANNUAL', startDate: '2026-12-14', endDate: '2026-12-18' }));

  const createShift = (workforceUserId: number) => shifts.createShift({
    workforceUserId, createdById: actor.id,
    startAt: new Date('2026-11-02T08:00:00+03:00'), endAt: new Date('2026-11-02T16:00:00+03:00'),
  });

  const person = (id: number) => db.getRepository(WorkforceUser).findOneBy({ id });

  async function waitForLockWaiters(expected: number) {
    // Date.now testte sabitlendiği için süre performance.now ile ölçülür
    const deadline = performance.now() + 5000;
    for (;;) {
      const [{ waiting }] = await db.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
      );
      if (waiting >= expected) return;
      if (performance.now() > deadline) throw new Error(`Kilit bekleyen işlem sayısı ${expected} olmadı (${waiting})`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  /**
   * İki işlemi belirli bir sırayla yarıştırır: engelleyici transaction personel satırını FOR UPDATE ile tutar,
   * önce `first` başlatılıp kilit beklediği görülür, sonra `second`. PostgreSQL satır kilidi bekleyenlerini
   * geliş sırasıyla (FIFO) sıraya aldığından, kilit bırakılınca `first` önce çalışır. İki sıra da ayrı
   * testlerle doğrulanır; sonuçlar sıraya göre beklenen değerle karşılaştırıldığı için FIFO varsayımı da sınanır.
   */
  async function ordered(personId: number, first: () => Promise<unknown>, second: () => Promise<unknown>) {
    const blocker = db.createQueryRunner();
    await blocker.connect();
    await blocker.startTransaction();
    try {
      await blocker.query(`SELECT id FROM "${schema}".workforce_user WHERE id = $1 FOR UPDATE`, [personId]);
      const firstResult = outcome(first());
      await waitForLockWaiters(1);
      const secondResult = outcome(second());
      await waitForLockWaiters(2);
      await blocker.commitTransaction();
      return [await firstResult, await secondResult] as const;
    } finally {
      if (blocker.isTransactionActive) await blocker.rollbackTransaction();
      await blocker.release();
    }
  }

  beforeAll(async () => {
    const entities = [WorkforceUser, Team, WorkOrder, WorkOrderStatusHistory, Account, OutboxEvent, LeaveRequest, Shift];
    const tables = getMetadataArgsStorage().tables.filter(({ target }) => entities.some((entity) => entity === target));
    const schemas = tables.map((table) => table.schema);
    tables.forEach((table) => { table.schema = schema; });
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.WORK_ORDERS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities, namingStrategy: new SnakeNamingStrategy(),
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = schemas[index]; });
    }
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
    // LeaveRequest entity'sinde ilişki tanımlı değil; FK yalnızca migration'da (CreateLeaveRequest, ON DELETE yok
    // = NO ACTION). Test şemasında da production ile aynı kısıt olsun:
    await db.query(`
      ALTER TABLE "${schema}".leave_request
        ADD CONSTRAINT fk_leave_request_workforce_user
        FOREIGN KEY (workforce_user_id) REFERENCES "${schema}".workforce_user(id)
    `);

    const outbox = new WorkOrderOutbox(db, correlation, { publishOne: jest.fn() } as unknown as WorkOrderEventsPublisher);
    const leavesService = new LeavesService(db, outbox);
    leaves = new LeavesController(
      leavesService, correlation, new ExpirePendingLeavesJob(leavesService),
      new ConfigService({ TIMESHEET_HOLIDAYS_JSON: loadHolidayCalendar() }),
    );
    shifts = new ShiftsService(db.getRepository(Shift));
    people = new WorkforceUsersService(db.getRepository(WorkforceUser));
    actor = await db.getRepository(Account).save({ username: 'admin', passwordHash: 'fixture', role: AccountRole.ADMIN });
  });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!db?.isInitialized) return;
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.destroy();
  });

  describe('kurallar', () => {
    it.each(LEAVE_STATUSES)('%s izin kaydı olan personel silinemez; personel ve izin kaydı korunur', async (status) => {
      const p = await createPerson();
      const leave = await insertLeave(p.id, status);

      await expect(outcome(people.remove(p))).resolves.toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasLeaves));
      expect(await person(p.id)).not.toBeNull();
      expect(await db.getRepository(LeaveRequest).findOneBy({ id: leave.id }))
        .toMatchObject({ workforceUserId: p.id, status });
    });

    it('vardiya ve izin kaydı olmayan personel silinir', async () => {
      const p = await createPerson();

      await expect(outcome(people.remove(p))).resolves.toEqual(OK);
      expect(await person(p.id)).toBeNull();
    });

    it('vardiyası olan personel silinemez; vardiya korunur (mevcut mesaj)', async () => {
      const p = await createPerson();
      const shift = await insertShift(p.id);

      await expect(outcome(people.remove(p))).resolves.toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasShifts));
      expect(await db.getRepository(Shift).findOneBy({ id: shift.id })).not.toBeNull();
    });

    it('öncelik: vardiya, izinden önce gelir', async () => {
      const p = await createPerson();
      await insertShift(p.id);
      await insertLeave(p.id, 'APPROVED');

      await expect(outcome(people.remove(p))).resolves.toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasShifts));
    });

    it('öncelik: izin, son aktif üye kuralından önce gelir', async () => {
      const team = await createTeam();
      const p = await createPerson(team.id);
      await createOpenWorkOrder(team.id);
      await insertLeave(p.id, 'REJECTED');

      await expect(outcome(people.remove(p))).resolves.toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasLeaves));
    });

    it('vardiya ve izin yoksa son aktif üye kuralı uygulanır (#7 regresyonu)', async () => {
      const team = await createTeam();
      const p = await createPerson(team.id);
      await createOpenWorkOrder(team.id);

      await expect(outcome(people.remove(p)))
        .resolves.toEqual(conflict(TEAM_INTEGRITY_MESSAGES.lastActiveMember('silinemez')));
    });

    it('veritabanı da izin kaydı olan personelin silinmesini engeller (FK değişmedi)', async () => {
      const p = await createPerson();
      await insertLeave(p.id, 'CANCELLED');

      const error = await db.query(`DELETE FROM "${schema}".workforce_user WHERE id = $1`, [p.id]).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(QueryFailedError);
      expect(((error as QueryFailedError).driverError as { code: string }).code).toBe('23503');
    });

    it('beklenmeyen FK ihlali 409 olur, loglanır, transaction rollback edilir ve kilit bırakılır', async () => {
      const p = await createPerson();
      // Bilinen kuralların hiçbirinin kapsamadığı bir referans (ör. ileride eklenecek bir tablo)
      await db.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".unknown_reference (
          workforce_user_id integer NOT NULL REFERENCES "${schema}".workforce_user(id)
        )`);
      await db.query(`INSERT INTO "${schema}".unknown_reference VALUES ($1)`, [p.id]);
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      await expect(outcome(people.remove(p))).resolves.toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasReferences));

      expect(warn).toHaveBeenCalledWith(expect.stringContaining(`workforceUserId=${p.id} table=unknown_reference`));
      expect(await person(p.id)).not.toBeNull();
      // Rollback edilmeseydi satır kilidi açık kalır ve bu sorgu lock_timeout ile düşerdi
      await db.transaction(async (manager) => {
        await manager.query(`SET LOCAL lock_timeout = '1s'`);
        await manager.query(`SELECT id FROM "${schema}".workforce_user WHERE id = $1 FOR UPDATE`, [p.id]);
      });
      // Bağlantı havuzu sağlıklı: aynı personel üzerinde yeni bir işlem başarıyla çalışır
      await expect(people.update(p, { phone: '5550000000' })).resolves.toMatchObject({ phone: '5550000000' });
    });
  });

  describe('eş zamanlı işlemler (iki sıra da deterministik)', () => {
    it('önce silme, sonra izin oluşturma: personel silinir, izin 404 alır ve kayıt oluşmaz', async () => {
      const p = await createPerson();

      const [removal, leave] = await ordered(p.id, () => people.remove(p), () => createLeave(p.id));

      expect(removal).toEqual(OK);
      expect(leave).toEqual(notFound);
      expect(await person(p.id)).toBeNull();
      expect(await db.getRepository(LeaveRequest).countBy({ workforceUserId: p.id })).toBe(0);
    });

    it('önce izin oluşturma, sonra silme: izin oluşur, silme 409 alır', async () => {
      const p = await createPerson();

      const [leave, removal] = await ordered(p.id, () => createLeave(p.id), () => people.remove(p));

      expect(leave).toEqual(OK);
      expect(removal).toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasLeaves));
      expect(await person(p.id)).not.toBeNull();
      expect(await db.getRepository(LeaveRequest).findOneBy({ workforceUserId: p.id })).toMatchObject({ status: 'PENDING' });
    });

    // Ekipli personel: silme ekip → personel kilitler, createShift yalnızca personeli; kilit sırası çakışmaz
    it('önce silme, sonra vardiya oluşturma: personel silinir, vardiya 404 alır', async () => {
      const team = await createTeam();
      const p = await createPerson(team.id);

      const [removal, shift] = await ordered(p.id, () => people.remove(p), () => createShift(p.id));

      expect(removal).toEqual(OK);
      expect(shift).toEqual(notFound);
      expect(await db.getRepository(Shift).countBy({ workforceUserId: p.id })).toBe(0);
    });

    it('önce vardiya oluşturma, sonra silme: vardiya oluşur, silme 409 alır', async () => {
      const team = await createTeam();
      const p = await createPerson(team.id);

      const [shift, removal] = await ordered(p.id, () => createShift(p.id), () => people.remove(p));

      expect(shift).toEqual(OK);
      expect(removal).toEqual(conflict(WORKFORCE_USER_DELETE_MESSAGES.hasShifts));
      expect(await person(p.id)).not.toBeNull();
    });
  });
});
