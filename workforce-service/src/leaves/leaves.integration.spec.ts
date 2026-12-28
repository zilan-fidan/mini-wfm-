import { ConfigService } from '@nestjs/config';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import type { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { loadHolidayCalendar } from '../shifts/calc/holiday-calendar';
import { Shift } from '../shifts/entities/shift.entity';
import { RotationPlanService } from '../shifts/rotation-plan.service';
import { ShiftsService } from '../shifts/shifts.service';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { ExpirePendingLeavesJob } from './expire-pending-leaves.job';
import { LeaveRequest } from './leave-request.entity';
import { LeavesController } from './leaves.controller';
import { LeavesService } from './leaves.service';

describe('İzinler (PostgreSQL)', () => {
  const schema = `leaves_test_${process.pid}_${Date.now()}`;
  const now = new Date('2026-10-25T09:00:00+03:00');
  let db: DataSource;
  let leaves: LeavesController;
  let expiration: ExpirePendingLeavesJob;
  const correlation = new CorrelationContextService();
  let shifts: ShiftsService;
  let rotation: RotationPlanService;
  let actor: Account;
  let person: WorkforceUser;
  let team: Team;

  beforeAll(async () => {
    const entities = [LeaveRequest, Team, Account, WorkforceUser, Shift, OutboxEvent];
    const tables = getMetadataArgsStorage().tables.filter(({ target }) => entities.some((entity) => entity === target));
    const schemas = tables.map((table) => table.schema);
    tables.forEach((table) => { table.schema = schema; });
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.SHIFTS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities, namingStrategy: new SnakeNamingStrategy(),
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = schemas[index]; });
    }
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
    const outbox = new WorkOrderOutbox(db, correlation, { publishOne: jest.fn() } as unknown as WorkOrderEventsPublisher);
    const service = new LeavesService(db, outbox);
    expiration = new ExpirePendingLeavesJob(service);
    leaves = new LeavesController(
      service,
      correlation,
      expiration,
      new ConfigService({ TIMESHEET_HOLIDAYS_JSON: loadHolidayCalendar() }),
    );
    shifts = new ShiftsService(db.getRepository(Shift));
    rotation = new RotationPlanService(db.getRepository(Shift));
    actor = await db.manager.save(db.manager.create(Account, {
      username: 'admin', passwordHash: 'fixture', role: AccountRole.ADMIN,
    }));
  });

  beforeEach(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
    await db.query(`TRUNCATE "${schema}".team, "${schema}".work_order_outbox CASCADE`);
    await db.manager.clear(LeaveRequest);
    team = await db.manager.save(db.manager.create(Team, { name: 'Ekip' }));
    person = await db.manager.save(db.manager.create(WorkforceUser, {
      firstname: 'Ayşe', lastname: 'Yılmaz', registrationNumber: '100', teamId: team.id,
    }));
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (!db?.isInitialized) return;
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.destroy();
  });

  const asActor = <T>(callback: () => T, role = actor.role) => correlation.run({
    correlationId: 'leave-integration', startedAt: performance.now(),
    actor: { id: actor.id, username: actor.username, role },
  }, callback);

  const create = (startDate: string, endDate = startDate) =>
    asActor(() => leaves.create({ workforceUserId: person.id, type: 'ANNUAL', startDate, endDate }));

  const decide = (id: number, action: 'approve' | 'reject' | 'cancel', note?: string) =>
    asActor(() => leaves.decide({ id, action, note }));

  const shift = (start: string, end: string) => shifts.createShift({
    workforceUserId: person.id, createdById: actor.id,
    startAt: new Date(start + '+03:00'), endAt: new Date(end + '+03:00'),
  });

  const conflict = (message: string) => ({ error: { statusCode: 409, message } });

  it.each([
    ['2026-10-26', '2026-10-30', 3.5],
    ['2026-10-30', '2026-11-02', 2],
    ['2026-12-15', '2026-12-15', 1],
  ])('%s – %s iş günü toplamını kaydeder', async (start, end, workdays) => {
    const leave = await create(start, end);
    expect(await asActor(() => leaves.findOne(leave.id))).toMatchObject({ workdays, status: 'PENDING' });
  });

  it('sıfır iş günü ve ters tarih aralığında 400 döner', async () => {
    await expect(create('2026-10-31', '2026-11-01')).rejects.toMatchObject({
      error: { statusCode: 400, message: 'Seçilen aralıkta iş günü yok' },
    });
    await expect(create('2026-12-15', '2026-12-14')).rejects.toMatchObject({ error: { statusCode: 400 } });
  });

  it('uç tarihte kesişen talebi engeller ve reddedilmiş talebin tarihlerini yeniden kabul eder', async () => {
    const approved = await create('2026-12-14', '2026-12-18');
    await decide(approved.id, 'approve');
    const rejected = await create('2026-12-21', '2026-12-22');
    await decide(rejected.id, 'reject', 'Plan değişti');
    await expect(create('2026-12-18', '2026-12-22')).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(create('2026-12-21', '2026-12-22')).resolves.toMatchObject({ workdays: 2 });
  });

  it('vardiya olan tarihleri onaylamaz ve yerel vardiya saatini bildirir', async () => {
    await shift('2026-12-29T08:00', '2026-12-29T16:00');
    const leave = await create('2026-12-28', '2026-12-30');
    await expect(decide(leave.id, 'approve')).rejects.toMatchObject(
      conflict('Bu tarihlerde personelin vardiyası var: 29.12.2026 08:00–16:00'),
    );
  });

  it('tekli ve geceye taşan vardiyaları engeller, komşu gün ve gece yarısı bitişini kabul eder', async () => {
    const leave = await create('2026-12-14', '2026-12-18');
    await decide(leave.id, 'approve');
    await expect(shift('2026-12-17T08:00', '2026-12-17T16:00')).rejects.toMatchObject(
      conflict('Personel 17.12.2026 tarihinde izinli'),
    );
    await expect(shift('2026-12-13T22:00', '2026-12-14T06:00')).rejects.toMatchObject(
      conflict('Personel 14.12.2026 tarihinde izinli'),
    );
    const saved = await shift('2026-12-13T14:00', '2026-12-13T22:00');
    await expect(shifts.updateShift(saved, {
      endAt: new Date('2026-12-14T00:00:00+03:00'),
    })).resolves.toMatchObject({ id: saved.id });
    await expect(shifts.updateShift(saved, {
      endAt: new Date('2026-12-14T00:01:00+03:00'),
    })).rejects.toMatchObject(conflict('Personel 14.12.2026 tarihinde izinli'));
  });

  it('toplu atamayı geri alır ve rotasyon planını güncel izinle hesaplar', async () => {
    const request = {
      startDate: '2026-12-14', days: 7,
      slots: [{ name: 'Sabah', startTime: '08:00', endTime: '16:00', required: 1 }],
    };
    const command = { teamId: team.id, request, apply: false };
    expect((await rotation.createRotationPlan(command, actor.id)).assignments.length).toBeGreaterThan(0);
    const leave = await create('2026-12-14');
    await decide(leave.id, 'approve');
    await expect(shifts.createTeamShifts({
      teamId: team.id, startAt: '2026-12-14T08:00:00+03:00', endAt: '2026-12-14T16:00:00+03:00',
    }, actor.id)).rejects.toMatchObject(conflict('Personel 14.12.2026 tarihinde izinli'));
    await expect(rotation.createRotationPlan({ ...command, apply: true }, actor.id)).rejects.toMatchObject({
      error: { statusCode: 409, details: expect.arrayContaining([expect.objectContaining({ date: '2026-12-14' })]) },
    });
    expect(await db.manager.count(Shift)).toBe(0);
  });

  it('eşzamanlı onaylardan birini ve tek karar olayını kaydeder', async () => {
    const leave = await create('2026-12-14', '2026-12-18');
    const outcomes = await Promise.allSettled([decide(leave.id, 'approve'), decide(leave.id, 'approve')]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes).toContainEqual(expect.objectContaining({
      status: 'rejected', reason: expect.objectContaining(conflict('Talep başka biri tarafından güncellendi')),
    }));
    const events = await db.manager.find(OutboxEvent);
    expect(events.filter(({ payload }) => payload.eventType === 'leaveDecided')).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({
        recipientAccountIds: [actor.id], body: 'İzin talebiniz onaylandı: Ayşe Yılmaz, 14–18 Aralık',
      }) }),
    ]);
  });

  it('oluşturma olayını yalnızca aktif adminlere gönderir', async () => {
    await db.manager.save(Account, [
      { username: 'second-admin', passwordHash: 'test', role: AccountRole.ADMIN },
      { username: 'inactive-admin', passwordHash: 'test', role: AccountRole.ADMIN, isActive: false },
      { username: 'planner', passwordHash: 'test', role: AccountRole.PLANNER },
    ]);
    const leave = await create('2026-10-26', '2026-10-30');
    const activeAdmins = await db.manager.find(Account, {
      where: { role: AccountRole.ADMIN, isActive: true },
    });
    const expectedRecipients = activeAdmins.map(({ id }) => id);
    expect(expectedRecipients).toHaveLength(2);
    expect(await db.manager.find(OutboxEvent)).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({
        eventType: 'leaveRequested', leaveId: leave.id,
        recipientAccountIds: expect.arrayContaining(expectedRecipients),
        body: 'Yeni izin talebi: Ayşe Yılmaz, 3,5 iş günü',
      }) }),
    ]);
    const [{ payload }] = await db.manager.find(OutboxEvent);
    expect(payload).toHaveProperty('recipientAccountIds.length', 2);
  });

  it('durum, personel ve tarih kesişimiyle sayfalı liste döner', async () => {
    const first = await create('2026-12-14', '2026-12-18');
    const second = await create('2026-12-21', '2026-12-22');
    await decide(second.id, 'reject', 'Plan değişti');
    await expect(asActor(() => leaves.list({ status: 'PENDING', workforceUserId: person.id, from: '2026-12-18', limit: 1 })))
      .resolves.toMatchObject({
        items: [{ id: first.id, createdBy: { username: actor.username }, workforceUser: { firstname: 'Ayşe', lastname: 'Yılmaz' } }],
        total: 1, page: 1, limit: 1,
      });
    await expect(asActor(() => leaves.findOne(first.id))).resolves.toMatchObject({
      id: first.id, workforceUser: { firstname: 'Ayşe', lastname: 'Yılmaz' },
    });
  });

  it('ret notunu ve onaylı iznin iptal koşullarını uygular', async () => {
    const leave = await create('2026-12-14');
    await expect(decide(leave.id, 'reject', '  ')).rejects.toMatchObject({ error: { statusCode: 400 } });
    await decide(leave.id, 'approve');
    await expect(decide(leave.id, 'reject', 'Plan değişti')).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(asActor(() => leaves.decide({ id: leave.id, action: 'cancel' }), AccountRole.PLANNER))
      .rejects.toMatchObject({ error: { statusCode: 403 } });
    jest.mocked(Date.now).mockReturnValueOnce(Date.parse('2026-12-13T21:00Z'));
    await expect(decide(leave.id, 'cancel')).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(decide(leave.id, 'cancel')).resolves.toMatchObject({ status: 'CANCELLED' });
  });

  it('eşzamanlı ve çakışan iki izin talebinden yalnızca birini kaydeder', async () => {
    const outcomes = await Promise.allSettled([create('2026-12-14'), create('2026-12-14')]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes).toContainEqual(expect.objectContaining({
      status: 'rejected', reason: expect.objectContaining({ error: expect.objectContaining({ statusCode: 409 }) }),
    }));
  });

  it('izin onayı ile çakışan vardiyanın birlikte kaydolmasını engeller', async () => {
    const leave = await create('2026-12-14');
    const outcomes = await Promise.allSettled([
      decide(leave.id, 'approve'), shift('2026-12-14T08:00', '2026-12-14T16:00'),
    ]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes).toContainEqual(expect.objectContaining({
      status: 'rejected', reason: expect.objectContaining({ error: expect.objectContaining({ statusCode: 409 }) }),
    }));
  });

  it('İstanbul 00:05 sınırında bekleyen izinleri bir kez kapatır ve talep sahibini bilgilendirir', async () => {
    const pending = await create('2026-12-14');
    const earlier = await create('2026-12-11');
    const future = await create('2026-12-15');
    const approved = await db.manager.save(LeaveRequest, {
      workforceUserId: person.id, createdById: actor.id,
      type: 'ANNUAL', workdays: 1, startDate: '2026-12-14', endDate: '2026-12-14', status: 'APPROVED',
    });
    const at = new Date('2026-12-13T21:05:00Z');

    await expect(expiration.run(at)).resolves.toEqual({ processed: 2 });
    await expect(expiration.run(at)).resolves.toEqual({ processed: 0 });
    expect(await db.manager.findBy(LeaveRequest, { status: 'EXPIRED' })).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: pending.id, decidedAt: at, decidedById: null }),
      expect.objectContaining({ id: earlier.id }),
    ]));
    expect(await db.manager.findOneBy(LeaveRequest, { id: future.id })).toMatchObject({ status: 'PENDING' });
    expect(await db.manager.findOneBy(LeaveRequest, { id: approved.id })).toMatchObject({ status: 'APPROVED' });
    const events = (await db.manager.find(OutboxEvent)).filter(({ payload }) => payload.eventType === 'leaveExpired');
    expect(events).toHaveLength(2);
    for (const leaveId of [pending.id, earlier.id]) {
      expect(events).toContainEqual(expect.objectContaining({ payload: expect.objectContaining({
        leaveId, recipientAccountIds: [actor.id], body: 'İzin talebi karara bağlanmadan süresi doldu',
      }) }));
    }
  });

  it('aynı anda tetiklenen iki çalışmada yalnızca bir bitiş olayı yazar', async () => {
    await create('2026-12-14');
    const at = new Date('2026-12-14T00:05:00+03:00');
    const results = await Promise.all([expiration.run(at), expiration.run(at)]);
    expect(results.map(({ processed }) => processed).sort()).toEqual([0, 1]);
    expect((await db.manager.find(OutboxEvent)).filter(({ payload }) => payload.eventType === 'leaveExpired')).toHaveLength(1);
  });

  it('viewer için izin nedenini ve karar notunu gizler, değişikliklere ve manuel işe izin vermez', async () => {
    const input = { workforceUserId: person.id, type: 'ANNUAL' as const,
      startDate: '2026-12-14', endDate: '2026-12-14', reason: 'Özel açıklama' };
    const leave = await asActor(() => leaves.create(input));
    await expect(asActor(() => leaves.create(input), AccountRole.VIEWER)).rejects.toMatchObject({ error: { statusCode: 403 } });
    await expect(asActor(() => leaves.decide({ id: leave.id, action: 'cancel' }), AccountRole.VIEWER))
      .rejects.toMatchObject({ error: { statusCode: 403 } });
    expect(() => asActor(() => leaves.expirePendingLeaves(), AccountRole.PLANNER)).toThrow();
    await decide(leave.id, 'reject', 'Özel not');
    await expect(asActor(() => leaves.findOne(leave.id), AccountRole.VIEWER))
      .resolves.toMatchObject({ status: 'REJECTED', reason: null, decisionNote: null });
    await expect(asActor(() => leaves.list({}), AccountRole.VIEWER))
      .resolves.toMatchObject({ items: [{ id: leave.id, reason: null, decisionNote: null }] });
    await expect(asActor(() => leaves.expirePendingLeaves())).resolves.toEqual({ processed: 0 });
  });
});
