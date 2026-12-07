import { RpcException } from '@nestjs/microservices';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderPriority } from '../work-orders/enums/work-order-priority.enum';
import { WorkOrdersService } from '../work-orders/work-orders.service';
import { TeamZone } from './entities/team-zone.entity';
import { Team } from './entities/team.entity';
import { TeamZonesService } from './team-zones.service';

function square(west: number, east: number, south = 41, north = 41.02) {
  return {
    type: 'Polygon',
    coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
  };
}

describe('Ekip bölgeleri (PostGIS entegrasyon)', () => {
  let db: DataSource;
  let zones: TeamZonesService;
  let workOrders: WorkOrdersService;
  let teamA: Team;
  let teamB: Team;
  let account: Account;
  const schema = `team_zones_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    const entities = [TeamZone, Team, WorkOrder, WorkforceUser, Account];
    const tables = getMetadataArgsStorage().tables.filter((table) =>
      entities.includes(table.target as typeof TeamZone));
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

    zones = new TeamZonesService(db);
    workOrders = new WorkOrdersService(db.getRepository(WorkOrder), db, {} as WorkOrderOutbox);
    teamA = await db.getRepository(Team).save({ name: 'Saha A' });
    teamB = await db.getRepository(Team).save({ name: 'Saha B' });
    account = await db.getRepository(Account).save({
      username: 'planner', passwordHash: 'test', role: AccountRole.PLANNER,
    });
  });

  beforeEach(async () => {
    await db.getRepository(TeamZone).clear();
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it('ortak kenarı ve köşeyi kabul eder, alan çakışmasını reddeder', async () => {
    const areaA = square(29, 29.02);
    const areaB = square(29.02, 29.04);
    const first = await zones.put(teamA.id, areaA);
    await zones.put(teamB.id, areaB);

    for (const area of [
      square(29.01, 29.03),
      square(29.005, 29.015, 41.005, 41.015),
      areaA,
    ]) {
      await expect(zones.put(teamB.id, area)).rejects.toMatchObject({
        error: { statusCode: 409, message: 'Bölge, Saha A ekibinin bölgesiyle çakışıyor' },
      });
    }
    expect(await zones.findOne(teamB.id)).toMatchObject({ area: areaB });

    await zones.put(teamB.id, square(29.02, 29.04, 41.02, 41.04));
    const updated = await zones.put(teamA.id, square(28.99, 29.02));
    expect(updated.id).toBe(first.id);
    expect(updated.createdAt).toEqual(first.createdAt);
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(first.updatedAt.getTime());
    expect(await zones.findAll()).toHaveLength(2);
  });

  it('eşzamanlı iki çakışan kayıttan yalnızca birini kabul eder', async () => {
    const results = await Promise.allSettled([
      zones.put(teamA.id, square(29, 29.02)),
      zones.put(teamB.id, square(29.01, 29.03)),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.reason).toBeInstanceOf(RpcException);
    expect(rejected?.reason.getError()).toMatchObject({ statusCode: 409 });
    expect(await zones.findAll()).toHaveLength(1);
  });

  it('API girdisinde [lng, lat] kullanır ve geçersiz poligonları 400 ile reddeder', async () => {
    const area = square(29, 29.02);
    expect(await zones.put(teamA.id, area)).toMatchObject({ area });
    const reversed = { ...area, coordinates: area.coordinates.map((ring) =>
      ring.map(([lng, lat]) => [lat, lng])) };
    const bowTie = {
      type: 'Polygon',
      coordinates: [[[29, 41], [29.02, 41.02], [29, 41.02], [29.02, 41], [29, 41]]],
    };
    const [ring] = area.coordinates;
    for (const invalid of [
      reversed,
      { type: 'MultiPolygon', coordinates: [area.coordinates] },
      { ...area, coordinates: [ring.slice(0, 4)] },
      { ...area, coordinates: [Array.from({ length: 501 }, () => ring[0])] },
    ]) {
      await expect(zones.put(teamA.id, invalid)).rejects.toMatchObject({
        error: { statusCode: 400 },
      });
    }
    await expect(zones.put(teamA.id, bowTie)).rejects.toMatchObject({
      error: { statusCode: 400, message: 'Poligon geometrisi geçersiz' },
    });
    expect(await zones.findOne(teamA.id)).toMatchObject({ area });
  });

  it('bölgeyi doğrudan siler ve ekip silinince bölgeyi otomatik siler', async () => {
    await zones.put(teamA.id, square(29, 29.02));
    await zones.remove(teamA.id);
    await expect(zones.findOne(teamA.id)).rejects.toMatchObject({ error: { statusCode: 404 } });

    const team = await db.getRepository(Team).save({ name: 'Silinecek ekip' });
    await zones.put(team.id, square(29, 29.02));
    await db.getRepository(Team).delete(team.id);
    expect(await zones.findAll()).toEqual([]);
  });

  it('iş emri detayında iç noktayı, sınırı, bölge dışını ve boş konumu ayırt eder', async () => {
    const areaA = square(29, 29.02);
    await zones.put(teamA.id, {
      ...areaA,
      coordinates: [...areaA.coordinates, ...square(29.005, 29.01, 41.005, 41.01).coordinates],
    });
    await zones.put(teamB.id, square(29.02, 29.04));

    const cases = [
      { location: { lng: 29.015, lat: 41.01 }, team: teamA },
      { location: { lng: 29.03, lat: 41.01 }, team: teamB },
      { location: { lng: 29, lat: 41.01 }, team: teamA },
      { location: { lng: 29.02, lat: 41.01 }, team: teamA },
      { location: { lng: 29.007, lat: 41.007 }, team: null },
      { location: { lng: 29.05, lat: 41.01 }, team: null },
      { location: null, team: null },
    ];

    for (const [index, { location, team }] of cases.entries()) {
      const workOrder = await db.getRepository(WorkOrder).save({
        code: `IE-ZONE-${index}`,
        title: 'Bölge testi',
        priority: WorkOrderPriority.MEDIUM,
        dueAt: new Date(),
        createdById: account.id,
        location,
      });

      expect(await workOrders.findWorkOrderDetail(workOrder.id)).toMatchObject({
        teamId: null,
        zone: team ? { teamId: team.id, teamName: team.name } : null,
      });
    }
  });

  it('eski kayıtların sınır sorgusunda depolanan konum hassasiyetini korur', async () => {
    await zones.put(teamA.id, square(29, 29.02));
    const orders = db.getRepository(WorkOrder);
    const workOrder = await orders.save({
      code: 'IE-ZONE-LEGACY',
      title: 'Eski konum kaydı',
      priority: WorkOrderPriority.MEDIUM,
      dueAt: new Date(),
      createdById: account.id,
    });

    // B28 öncesi koordinatlar double precision olarak kaydediliyordu.
    await orders.createQueryBuilder()
      .update()
      .set({ location: () => 'ST_SetSRID(ST_MakePoint(28.9999999999, 41.01), 4326)::geography' })
      .where('id = :id', { id: workOrder.id })
      .execute();

    expect(await workOrders.findWorkOrderDetail(workOrder.id)).toMatchObject({ zone: null });
  });
});
