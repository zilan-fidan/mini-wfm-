import { HttpStatus } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { DataSource, getMetadataArgsStorage, QueryFailedError } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import { LeaveRequest } from '../leaves/leave-request.entity';
import { Shift } from '../shifts/entities/shift.entity';
import { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatusHistory } from '../work-orders/entities/work-order-status-history.entity';
import { WorkOrderPriority } from '../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { WorkforceUsersService } from '../workforce-users/workforce-users.service';
import { Team } from './entities/team.entity';
import { TEAM_INTEGRITY_MESSAGES } from './team-integrity';
import { TeamsService } from './teams.service';

type Outcome = { ok: true } | { ok: false; statusCode: number; message: string };

// RpcException dışındaki hatalar (deadlock, FK ihlali, 500) testi düşürür: beklenmeyen hata yok sayılmaz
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

const conflict = (message: string): Outcome => ({ ok: false, statusCode: HttpStatus.CONFLICT, message });
const lastMember = TEAM_INTEGRITY_MESSAGES.lastActiveMember;

// Gerçek PostgreSQL; yalnızca bu test için oluşturulan şema kullanılır.
describe('Ekip – personel – iş emri bütünlüğü (PostgreSQL entegrasyon)', () => {
  let db: DataSource;
  let teams: TeamsService;
  let people: WorkforceUsersService;
  let workOrders: WorkOrdersService;
  let accountId: number;
  const schema = `team_integrity_test_${process.pid}_${Date.now()}`;
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
  let seq = 0;

  const createTeam = (overrides: Partial<Team> = {}) => {
    seq += 1;
    return db.getRepository(Team).save({ name: `Ekip ${seq}`, isActive: true, ...overrides });
  };

  const createPerson = (teamId: number | null, overrides: Partial<WorkforceUser> = {}) => {
    seq += 1;
    return db.getRepository(WorkforceUser).save({
      firstname: `Ad${seq}`,
      lastname: 'Soyad',
      registrationNumber: `TI-${seq}`,
      isActive: true,
      teamId,
      ...overrides,
    });
  };

  const createWorkOrder = (status: WorkOrderStatus, teamId: number | null) => {
    seq += 1;
    return db.getRepository(WorkOrder).save({
      code: `IE-TI-${seq}`,
      title: `İş emri ${seq}`,
      priority: WorkOrderPriority.MEDIUM,
      status,
      teamId,
      dueAt: future,
      createdById: accountId,
    });
  };

  const assign = (workOrder: WorkOrder, teamId: number) =>
    workOrders.changeWorkOrderStatus(
      workOrder.id, WorkOrderStatus.ASSIGNED, teamId, null, accountId, AccountRole.ADMIN, workOrder.version,
    );

  const team = (id: number) => db.getRepository(Team).findOneBy({ id });
  const person = (id: number) => db.getRepository(WorkforceUser).findOneBy({ id });
  const activeMemberCount = (teamId: number) => db.getRepository(WorkforceUser).countBy({ teamId, isActive: true });

  /**
   * Ekip satırını ayrı bir transaction'da FOR UPDATE ile tutar, verilen işlemleri başlatır ve hepsi
   * gerçekten kilit beklemeye geçene kadar bekler; ardından kilidi bırakır. Böylece işlemler her
   * çalıştırmada aynı anda yarışır (zamanlamaya bağlı, ara sıra geçen test değildir).
   */
  async function race(teamId: number, operations: (() => Promise<unknown>)[]): Promise<Outcome[]> {
    const blocker = db.createQueryRunner();
    await blocker.connect();
    await blocker.startTransaction();
    try {
      await blocker.query(`SELECT id FROM "${schema}".team WHERE id = $1 FOR UPDATE`, [teamId]);
      const results = Promise.all(operations.map((operation) => outcome(operation())));

      const deadline = Date.now() + 5000;
      for (;;) {
        const [{ waiting }] = await db.query(
          `SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
        );
        if (waiting >= operations.length) break;
        if (Date.now() > deadline) throw new Error(`İşlemler kilit beklemeye geçmedi (bekleyen: ${waiting})`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      await blocker.commitTransaction();
      return await results;
    } finally {
      if (blocker.isTransactionActive) await blocker.rollbackTransaction();
      await blocker.release();
    }
  }

  beforeAll(async () => {
    // Personel silme vardiya ve izin kayıtlarını da kontrol eder
    const entities = [Team, WorkforceUser, WorkOrder, WorkOrderStatusHistory, Account, OutboxEvent, Shift, LeaveRequest];
    const tables = getMetadataArgsStorage().tables.filter((table) => entities.includes(table.target as typeof Team));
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

    const outbox = new WorkOrderOutbox(
      db, new CorrelationContextService(), { publishOne: jest.fn() } as unknown as WorkOrderEventsPublisher,
    );
    teams = new TeamsService(db.getRepository(Team), db.getRepository(WorkforceUser));
    people = new WorkforceUsersService(db.getRepository(WorkforceUser));
    workOrders = new WorkOrdersService(db.getRepository(WorkOrder), db, outbox);

    const account = await db.getRepository(Account).save({
      username: 'planner', passwordHash: 'test', role: AccountRole.ADMIN,
    });
    accountId = account.id;
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  describe('ekip pasifleştirme', () => {
    it.each([WorkOrderStatus.OPEN, WorkOrderStatus.ASSIGNED, WorkOrderStatus.IN_PROGRESS])(
      '%s iş emri olan ekip pasife alınamaz: 409 ve ekip aktif kalır',
      async (status) => {
        const t = await createTeam();
        await createWorkOrder(status, t.id);

        await expect(outcome(teams.update(t, { isActive: false })))
          .resolves.toEqual(conflict(TEAM_INTEGRITY_MESSAGES.deactivateWithOpenWorkOrders));
        expect((await team(t.id))?.isActive).toBe(true);
      },
    );

    it('yalnızca kapalı iş emirleri olan ekip pasife alınabilir', async () => {
      const t = await createTeam();
      await createWorkOrder(WorkOrderStatus.COMPLETED, t.id);
      await createWorkOrder(WorkOrderStatus.CANCELLED, t.id);

      await expect(teams.update(t, { isActive: false })).resolves.toMatchObject({ isActive: false });
    });

    it('açık iş emri olan ekibin adı ve açıklaması güncellenebilir; yalnızca gönderilen alanlar değişir', async () => {
      const t = await createTeam({ description: 'Eski' });
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      const updated = await teams.update(t, { name: `${t.name} (Yeni)` });

      expect(updated).toMatchObject({ name: `${t.name} (Yeni)`, description: 'Eski', isActive: true });
    });

    it('pasif ekip yeniden aktife alınabilir', async () => {
      const t = await createTeam({ isActive: false });

      await expect(teams.update(t, { isActive: true })).resolves.toMatchObject({ isActive: true });
    });
  });

  describe('ekip silme', () => {
    it('üyesi olan ekip silinemez: 409', async () => {
      const t = await createTeam();
      await createPerson(t.id);
      await createPerson(t.id, { isActive: false });

      await expect(outcome(teams.remove(t)))
        .resolves.toEqual(conflict('Ekipte 2 personel var. Silmeden önce personelleri ekipten çıkarın'));
    });

    it('açık iş emri olan ekip silinemez: 409', async () => {
      const t = await createTeam();
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await expect(outcome(teams.remove(t)))
        .resolves.toEqual(conflict(TEAM_INTEGRITY_MESSAGES.deleteWithOpenWorkOrders));
    });

    it('yalnızca kapalı iş emri olan ekip silinemez ve iş emrinin ekip bilgisi korunur', async () => {
      const t = await createTeam();
      const workOrder = await createWorkOrder(WorkOrderStatus.COMPLETED, t.id);

      await expect(outcome(teams.remove(t)))
        .resolves.toEqual(conflict(TEAM_INTEGRITY_MESSAGES.deleteWithWorkOrderHistory));
      expect(await team(t.id)).not.toBeNull();
      expect((await db.getRepository(WorkOrder).findOneByOrFail({ id: workOrder.id })).teamId).toBe(t.id);
    });

    it('üyesi ve iş emri olmayan ekip silinir', async () => {
      const t = await createTeam();

      await teams.remove(t);

      expect(await team(t.id)).toBeNull();
    });

    it('veritabanı da iş emri olan ekibin silinmesini engeller (FK RESTRICT, SET NULL değil)', async () => {
      const t = await createTeam();
      const workOrder = await createWorkOrder(WorkOrderStatus.COMPLETED, t.id);

      const error = await db.query(`DELETE FROM "${schema}".team WHERE id = $1`, [t.id]).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(QueryFailedError);
      expect(((error as QueryFailedError).driverError as { code: string }).code).toBe('23503');
      expect((await db.getRepository(WorkOrder).findOneByOrFail({ id: workOrder.id })).teamId).toBe(t.id);
    });
  });

  describe('son aktif üye kuralı', () => {
    it('açık iş emri olan ekibin son aktif üyesi ekipten çıkarılamaz', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      await createPerson(t.id, { isActive: false }); // pasif üye sayılmaz
      await createWorkOrder(WorkOrderStatus.IN_PROGRESS, t.id);

      await expect(outcome(teams.removeMember(t.id, member.id)))
        .resolves.toEqual(conflict(lastMember('ekipten çıkarılamaz')));
      expect((await person(member.id))?.teamId).toBe(t.id);
    });

    it('başka aktif üye varsa üye çıkarılabilir', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await teams.removeMember(t.id, member.id);

      expect((await person(member.id))?.teamId).toBeNull();
    });

    it('açık iş emri yoksa son aktif üye çıkarılabilir', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.COMPLETED, t.id);

      await teams.removeMember(t.id, member.id);

      expect((await person(member.id))?.teamId).toBeNull();
    });

    it('pasif üye, açık iş emri olsa da çıkarılabilir (aktif üye sayısını değiştirmez)', async () => {
      const t = await createTeam();
      await createPerson(t.id);
      const passive = await createPerson(t.id, { isActive: false });
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await teams.removeMember(t.id, passive.id);

      expect((await person(passive.id))?.teamId).toBeNull();
    });

    it('servis katmanı da üyeliği kilit altında doğrular: başka ekipteki personel için 404', async () => {
      const t = await createTeam();
      const other = await createTeam();
      const member = await createPerson(other.id);

      await expect(outcome(teams.removeMember(t.id, member.id)))
        .resolves.toEqual({ ok: false, statusCode: HttpStatus.NOT_FOUND, message: 'Personel bu ekipte değil' });
    });

    it('son aktif üye pasife alınamaz; diğer alanlar güncellenebilir', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await expect(outcome(people.update(member, { isActive: false })))
        .resolves.toEqual(conflict(lastMember('pasife alınamaz')));
      expect((await person(member.id))?.isActive).toBe(true);

      const updated = await people.update(member, { phone: '5551234567' });
      expect(updated).toMatchObject({ phone: '5551234567', isActive: true, team: { id: t.id } });
    });

    it('başka aktif üye varsa personel pasife alınabilir', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await expect(people.update(member, { isActive: false })).resolves.toMatchObject({ isActive: false });
    });

    it('ekipsiz personel pasife alınabilir', async () => {
      const loner = await createPerson(null);

      await expect(people.update(loner, { isActive: false })).resolves.toMatchObject({ isActive: false, team: null });
    });

    it('son aktif üye silinemez; kural yoksa silinir', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      const workOrder = await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      await expect(outcome(people.remove(member))).resolves.toEqual(conflict(lastMember('silinemez')));
      expect(await person(member.id)).not.toBeNull();

      await db.getRepository(WorkOrder).update(workOrder.id, { status: WorkOrderStatus.COMPLETED });
      await people.remove(member);
      expect(await person(member.id)).toBeNull();
    });
  });

  describe('üye ekleme ve atama', () => {
    it('servis katmanı pasif ekibe üye eklemeyi kilit altında reddeder', async () => {
      const t = await createTeam({ isActive: false });
      const loner = await createPerson(null);

      await expect(outcome(teams.addMember(t.id, loner.id)))
        .resolves.toEqual(conflict('Pasif bir ekibe personel eklenemez'));
    });

    it('pasif ekibe veya aktif üyesi olmayan ekibe atama yapılamaz (mevcut kural korunur)', async () => {
      const passive = await createTeam({ isActive: false });
      await createPerson(passive.id);
      const empty = await createTeam();
      await createPerson(empty.id, { isActive: false });

      await expect(outcome(assign(await createWorkOrder(WorkOrderStatus.OPEN, null), passive.id)))
        .resolves.toEqual(conflict('Pasif ekibe iş emri atanamaz'));
      await expect(outcome(assign(await createWorkOrder(WorkOrderStatus.OPEN, null), empty.id)))
        .resolves.toEqual(conflict('Aktif üyesi olmayan ekibe iş emri atanamaz'));
    });
  });

  describe('eş zamanlı işlemler', () => {
    it('açık iş emri olan ekibin son iki aktif üyesi aynı anda çıkarılırsa yalnızca biri çıkar', async () => {
      const t = await createTeam();
      const a = await createPerson(t.id);
      const b = await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.ASSIGNED, t.id);

      const results = await race(t.id, [() => teams.removeMember(t.id, a.id), () => teams.removeMember(t.id, b.id)]);

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => !r.ok)).toEqual([conflict(lastMember('ekipten çıkarılamaz'))]);
      expect(await activeMemberCount(t.id)).toBe(1);
    });

    it('üye çıkarma ile pasife alma aynı anda gelirse ekip aktif personelsiz kalmaz', async () => {
      const t = await createTeam();
      const a = await createPerson(t.id);
      const b = await createPerson(t.id);
      await createWorkOrder(WorkOrderStatus.IN_PROGRESS, t.id);

      const results = await race(t.id, [() => teams.removeMember(t.id, a.id), () => people.update(b, { isActive: false })]);

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(await activeMemberCount(t.id)).toBe(1);
    });

    it('atama ile son aktif üyenin çıkarılması yarışırsa atanmış iş emri aktif personelsiz kalmaz', async () => {
      const t = await createTeam();
      const member = await createPerson(t.id);
      const workOrder = await createWorkOrder(WorkOrderStatus.OPEN, null);

      const [assignment, removal] = await race(t.id, [() => assign(workOrder, t.id), () => teams.removeMember(t.id, member.id)]);

      // İki geçerli sonuç: atama kazanır ve çıkarma reddedilir, ya da çıkarma kazanır ve atama reddedilir
      expect([assignment, removal]).toContainEqual(expect.objectContaining({ ok: false, statusCode: HttpStatus.CONFLICT }));
      expect([assignment.ok, removal.ok].filter(Boolean)).toHaveLength(1);
      const saved = await db.getRepository(WorkOrder).findOneByOrFail({ id: workOrder.id });
      if (saved.status === WorkOrderStatus.ASSIGNED) {
        expect(await activeMemberCount(t.id)).toBe(1);
      } else {
        expect(saved).toMatchObject({ status: WorkOrderStatus.OPEN, teamId: null });
      }
    });

    it('atama ile ekip pasifleştirme yarışırsa pasif ekipte açık iş emri oluşmaz', async () => {
      const t = await createTeam();
      await createPerson(t.id);
      const workOrder = await createWorkOrder(WorkOrderStatus.OPEN, null);

      const [assignment, deactivation] = await race(t.id, [() => assign(workOrder, t.id), () => teams.update(t, { isActive: false })]);

      expect([assignment.ok, deactivation.ok].filter(Boolean)).toHaveLength(1);
      const current = await team(t.id);
      const openOnTeam = await db.getRepository(WorkOrder).countBy({ teamId: t.id, status: WorkOrderStatus.ASSIGNED });
      expect(current?.isActive === false && openOnTeam > 0).toBe(false);
    });

    it('ekip silme ile üye ekleme yarışırsa 500 yerine tutarlı bir sonuç oluşur', async () => {
      const t = await createTeam();
      const loner = await createPerson(null);

      const [removal, addition] = await race(t.id, [() => teams.remove(t), () => teams.addMember(t.id, loner.id)]);

      const exists = (await team(t.id)) !== null;
      const memberTeam = (await person(loner.id))?.teamId ?? null;
      if (removal.ok) {
        expect(exists).toBe(false);
        expect(addition).toEqual({ ok: false, statusCode: HttpStatus.NOT_FOUND, message: 'Ekip bulunamadı' });
        expect(memberTeam).toBeNull();
      } else {
        expect(exists).toBe(true);
        expect(addition.ok).toBe(true);
        expect(memberTeam).toBe(t.id);
        expect(removal).toEqual(conflict('Ekipte 1 personel var. Silmeden önce personelleri ekipten çıkarın'));
      }
    });
  });
});
