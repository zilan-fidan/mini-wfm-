import { LeaveRequest } from '../leaves/leave-request.entity';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { AccountRole } from '../account/entities/account-role.enum';
import { Account } from '../account/entities/account.entity';
import { Shift } from '../shifts/entities/shift.entity';
import { Team } from '../teams/entities/team.entity';
import { WorkOrderStatusHistory } from '../work-orders/entities/work-order-status-history.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatus as Status } from '../work-orders/enums/work-order-status.enum';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { DashboardSummaryService } from './dashboard-summary.service';

describe('Ana sayfa özeti (PostgreSQL)', () => {
  const schema = `dashboard_test_${process.pid}_${Date.now()}`;
  const entities = [LeaveRequest, Account, Shift, Team, WorkOrderStatusHistory, WorkOrder, WorkforceUser];
  const now = new Date('2026-12-15T14:00:00+03:00');
  let db: DataSource;
  let service: DashboardSummaryService;
  let activeTeam: Team;
  let emptyTeam: Team;

  beforeAll(async () => {
    const metadata = getMetadataArgsStorage();
    const tables = metadata.tables.filter((table) => entities.some((entity) => entity === table.target));
    const originalSchemas = tables.map((table) => table.schema);
    const codeColumn = metadata.columns.find((column) => column.target === WorkOrder && column.propertyName === 'code')!;
    const originalDefault = codeColumn.options.default;
    tables.forEach((table) => { table.schema = schema; });
    codeColumn.options.default = undefined;
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.WORK_ORDERS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities,
        namingStrategy: new SnakeNamingStrategy(),
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = originalSchemas[index]; });
      codeColumn.options.default = originalDefault;
    }

    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
    service = new DashboardSummaryService(db);
    const account = await db.getRepository(Account).save({
      username: 'dashboard-fixture', passwordHash: 'fixture', role: AccountRole.ADMIN,
    });
    const inactiveTeam = await db.getRepository(Team).save({ name: 'Pasif ekip', isActive: false });
    activeTeam = await db.getRepository(Team).save({ name: 'Aktif ekip' });
    emptyTeam = await db.getRepository(Team).save({ name: 'Boş ekip' });

    const orders = await db.getRepository(WorkOrder).save([
      { status: Status.OPEN, dueAt: '2026-12-16T09:00:00+03:00', teamId: null },
      { status: Status.ASSIGNED, dueAt: '2026-12-15T10:00:00+03:00', teamId: activeTeam.id },
      { status: Status.IN_PROGRESS, dueAt: '2026-12-14T11:00:00+03:00', teamId: inactiveTeam.id },
      { status: Status.COMPLETED, dueAt: '2026-12-15T10:00:00+03:00', teamId: activeTeam.id },
      { status: Status.COMPLETED, dueAt: '2026-12-14T10:00:00+03:00', teamId: null },
      { status: Status.CANCELLED, dueAt: '2026-12-14T10:00:00+03:00', teamId: activeTeam.id },
    ].map((order, index) => ({
      ...order,
      code: `IE-${index + 1}`,
      title: 'Örnek iş emri',
      createdById: account.id,
      createdAt: new Date(index < 3 ? '2026-12-15T00:10:00+03:00' : '2026-12-09T01:00:00+03:00'),
    })));
    await db.getRepository(WorkOrderStatusHistory).save([
      { workOrderId: orders[3].id, changedAt: new Date('2026-12-14T21:30:00Z') },
      { workOrderId: orders[4].id, changedAt: new Date('2026-12-14T23:50:00+03:00') },
    ].map((entry) => ({ ...entry, toStatus: Status.COMPLETED, changedById: account.id })));

    const [first, second, third] = await db.getRepository(WorkforceUser).save(
      [true, true, false].map((isActive, index) => ({
        firstname: 'Örnek', lastname: 'Personel', registrationNumber: `D-${index}`, isActive,
      })),
    );
    const leaveFields = { type: 'ANNUAL' as const, workdays: 1, createdById: account.id };
    await db.getRepository(LeaveRequest).save([
      { ...leaveFields, workforceUserId: third.id, status: 'APPROVED', startDate: '2026-12-15', endDate: '2026-12-15' },
      { ...leaveFields, workforceUserId: first.id, status: 'PENDING', startDate: '2026-12-16', endDate: '2026-12-16' },
      { ...leaveFields, workforceUserId: second.id, status: 'REJECTED', startDate: '2026-12-15', endDate: '2026-12-15' },
    ]);
    await db.getRepository(Shift).save([
      [first.id, '2026-12-14T23:00:00+03:00', '2026-12-15T02:00:00+03:00'],
      [first.id, '2026-12-15T09:00:00+03:00', '2026-12-15T13:00:00+03:00'],
      [second.id, '2026-12-15T13:00:00+03:00', '2026-12-15T17:00:00+03:00'],
      [third.id, '2026-12-14T19:00:00+03:00', '2026-12-15T00:00:00+03:00'],
      [third.id, '2026-12-16T00:00:00+03:00', '2026-12-16T06:00:00+03:00'],
    ].map(([workforceUserId, startAt, endAt]) => ({
      workforceUserId: Number(workforceUserId),
      startAt: new Date(String(startAt)),
      endAt: new Date(String(endAt)),
      createdById: account.id,
    })));
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      try {
        await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await db.destroy();
      }
    }
  });

  it('örnek tablodaki açık, geciken ve tamamlanan sayıları ve sıfır günleri döndürür', async () => {
    const summary = await service.buildSummary(now);
    expect(summary).toMatchObject({
      openWorkOrders: 3,
      overdueWorkOrders: 2,
      completedToday: 1,
      pendingLeaves: 1,
      onLeaveToday: 1,
      generatedAt: now.toISOString(),
    });
    expect(summary.last7Days).toEqual([
      { date: '2026-12-09', opened: 3, completed: 0 },
      { date: '2026-12-10', opened: 0, completed: 0 },
      { date: '2026-12-11', opened: 0, completed: 0 },
      { date: '2026-12-12', opened: 0, completed: 0 },
      { date: '2026-12-13', opened: 0, completed: 0 },
      { date: '2026-12-14', opened: 0, completed: 1 },
      { date: '2026-12-15', opened: 3, completed: 1 },
    ]);
  });

  it('UTC’de 14 Aralık gecesi olan tamamlanmayı İstanbul’da 15 Aralık’a sayar', async () => {
    // İstanbul’da 15 Aralık başladı, UTC takvimi hâlâ 14 Aralık.
    const summary = await service.buildSummary(new Date('2026-12-14T21:45:00Z'));
    expect(summary.completedToday).toBe(1);
    expect(summary.last7Days.at(-1)).toEqual({ date: '2026-12-15', opened: 3, completed: 1 });
  });

  it('vardiya sınırlarını ve aktif ekipleri sayar, ekip sayısı sorgu sayısını artırmaz', async () => {
    const logQuery = jest.spyOn(db.logger, 'logQuery');
    try {
      const summary = await service.buildSummary(now);
      expect(summary.staffOnShiftToday).toEqual({ onShift: 2, activeTotal: 2 });
      expect(summary.byTeam).toEqual([
        { teamId: activeTeam.id, teamName: activeTeam.name, openWorkOrders: 1, overdueWorkOrders: 1 },
        { teamId: emptyTeam.id, teamName: emptyTeam.name, openWorkOrders: 0, overdueWorkOrders: 0 },
      ]);
      const queryCount = logQuery.mock.calls.length;
      expect(queryCount).toBe(7);

      await db.getRepository(Team).save({ name: 'Yeni ekip' });
      logQuery.mockClear();
      expect((await service.buildSummary(now)).byTeam).toHaveLength(3);
      expect(logQuery).toHaveBeenCalledTimes(queryCount);
    } finally {
      logQuery.mockRestore();
    }
  });
});
