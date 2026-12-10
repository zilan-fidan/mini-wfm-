import { DataSource, getMetadataArgsStorage, type LogLevel, type LogMessage } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import { LocationQueryLogger, STAFF_LOCATION_QUERY } from '../common/geo/location-query.logger';
import { Team } from '../teams/entities/team.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkforceUserLocation } from './entities/workforce-user-location.entity';
import { WorkforceUser } from './entities/workforce-user.entity';
import { StaffLocationsService } from './staff-locations.service';

class CapturingLogger extends LocationQueryLogger {
  entries: LogMessage[] = [];

  protected writeLog(_level: LogLevel, messages: LogMessage | LogMessage[]) {
    this.entries.push(...[messages].flat());
  }
}

describe('Son personel konumu (PostGIS entegrasyon)', () => {
  let db: DataSource;
  let service: StaffLocationsService;
  let team: Team;
  let ayse: WorkforceUser;
  let mehmet: WorkforceUser;
  let zeynep: WorkforceUser;
  let ali: WorkforceUser;
  let inactive: WorkforceUser;
  let located: WorkOrder;
  let unlocated: WorkOrder;
  const schema = `staff_location_test_${process.pid}_${Date.now()}`;
  const logger = new CapturingLogger('all');
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  beforeAll(async () => {
    const entities = [WorkforceUserLocation, WorkforceUser, Team, WorkOrder, Account];
    const tables = getMetadataArgsStorage().tables
      .filter((table) => entities.includes(table.target as typeof WorkforceUserLocation));
    const originalSchemas = tables.map((table) => table.schema);
    tables.forEach((table) => { table.schema = schema; });
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.WORK_ORDERS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities,
        namingStrategy: new SnakeNamingStrategy(),
        logger,
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = originalSchemas[index]; });
    }

    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
    service = new StaffLocationsService(db);
    const teams = db.getRepository(Team);
    team = await teams.save({ name: 'Saha A' });
    const otherTeam = await teams.save({ name: 'Saha B' });
    const people = db.getRepository(WorkforceUser);
    [ayse, mehmet, zeynep, ali, inactive] = await people.save([
      { firstname: 'Ayşe', lastname: 'Kaya', registrationNumber: 'P-1', teamId: team.id },
      { firstname: 'Mehmet', lastname: 'Yılmaz', registrationNumber: 'P-2', teamId: otherTeam.id },
      { firstname: 'Zeynep', lastname: 'Demir', registrationNumber: 'P-3', teamId: team.id },
      { firstname: 'Ali', lastname: 'Çelik', registrationNumber: 'P-4' },
      { firstname: 'Pasif', lastname: 'Personel', registrationNumber: 'P-5', isActive: false },
    ]);
    const account = await db.getRepository(Account).save({
      username: 'planner', passwordHash: 'test', role: AccountRole.PLANNER,
    });
    const orders = db.getRepository(WorkOrder);
    const dueAt = new Date(Date.now() + 86_400_000);
    located = await orders.save({
      code: 'IE-STAFF-1', title: 'Konumlu iş emri', dueAt, createdById: account.id,
      location: { lat: 41, lng: 29 },
    });
    unlocated = await orders.save({
      code: 'IE-STAFF-2', title: 'Konumsuz iş emri', dueAt, createdById: account.id,
    });
  });

  beforeEach(async () => {
    await db.getRepository(WorkforceUserLocation).clear();
    logger.entries.length = 0;
  });

  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await db.destroy();
    }
  });

  it('5 km örneğinde Ayşe ve Mehmet’i döndürür, uzak Zeynep ile çevrimdışı Ali’yi eler', async () => {
    const lng = 29;
    await Promise.all([
      service.record(ayse.id, { lat: 41.010792, lng, recordedAt: ago(1) }),
      service.record(mehmet.id, { lat: 41.044067, lng, recordedAt: ago(2) }),
      service.record(zeynep.id, { lat: 41.045865, lng, recordedAt: ago(1) }),
      service.record(ali.id, { lat: 41.001, lng, recordedAt: ago(8) }),
    ]);

    const result = await service.findNearby(located.id, 5000);
    expect(result.map(({ id }) => id)).toEqual([ayse.id, mehmet.id]);
    expect(result[0].distanceM).toBeGreaterThan(1190);
    expect(result[0].distanceM).toBeLessThan(1210);
    expect(result[1].distanceM).toBeGreaterThan(4890);
    expect(result[1].distanceM).toBeLessThan(4910);
    expect(result[0]).toMatchObject({
      firstname: 'Ayşe', lastname: 'Kaya', team: { id: team.id, name: 'Saha A' },
      location: { lat: 41.010792, lng },
    });
    expect((await service.findLive()).map(({ id }) => id)).toEqual([ayse.id, mehmet.id, zeynep.id]);
    expect((await service.findLive(team.id)).map(({ id }) => id)).toEqual([ayse.id, zeynep.id]);
  });

  it('100 eşzamanlı konumdan yalnızca en yenisini tek satırda saklar', async () => {
    const now = Date.now() - 60_000;
    const readings = Array.from({ length: 100 }, (_, index) => ({
      recordedAt: new Date(now - index * 1000).toISOString(),
      lat: 41 + index / 1000,
      lng: 29,
    }));
    await Promise.all(readings.map((reading) => service.record(ayse.id, reading)));
    const stored = await db.getRepository(WorkforceUserLocation).find();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      workforceUserId: ayse.id,
      recordedAt: new Date(readings[0].recordedAt),
      location: { lat: readings[0].lat, lng: readings[0].lng },
    });
  });

  it('10:01 okumasını geç gelen 10:00:30 veya eşit zamanlı kayıt değiştirmez', async () => {
    const later = { lat: 41.01, lng: 29, recordedAt: '2026-01-01T10:01:00+03:00' };
    expect(await service.record(ayse.id, later)).toEqual({ updated: true });
    expect(logger.entries).toHaveLength(1);
    const repo = db.getRepository(WorkforceUserLocation);
    const stored = await repo.findOneByOrFail({ workforceUserId: ayse.id });
    expect(await service.record(ayse.id, { ...later, lat: 41.02, recordedAt: '2026-01-01T10:00:30+03:00' }))
      .toEqual({ updated: false });
    expect(await service.record(ayse.id, { ...later, lat: 41.03 })).toEqual({ updated: false });
    expect(await repo.findOneByOrFail({ workforceUserId: ayse.id })).toEqual(stored);
  });

  it('ölçüm zamanına göre beş dakikayı ve güncel personel durumunu uygular', async () => {
    const position = { lat: 41, lng: 29 };
    await service.record(ayse.id, { ...position, recordedAt: ago(4.9) });
    await service.record(ali.id, { ...position, recordedAt: ago(5.1) });
    await db.getRepository(WorkforceUserLocation).save({
      workforceUserId: inactive.id, location: position, recordedAt: new Date(),
    });

    expect((await service.findLive()).map(({ id }) => id)).toEqual([ayse.id]);
    expect((await service.findNearby(located.id, 5000)).map(({ id }) => id)).toEqual([ayse.id]);
  });

  it('bulunamayan veya pasif personeli, ileri tarihi ve konumsuz iş emrini ele alır', async () => {
    const location = { lat: 41, lng: 29, recordedAt: ago(0) };
    await expect(service.record(2147483647, location)).rejects.toMatchObject({ error: { statusCode: 404 } });
    await expect(service.record(inactive.id, location)).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(service.record(ayse.id, { ...location, recordedAt: ago(-2) }))
      .rejects.toMatchObject({ error: { statusCode: 400 } });
    await expect(service.record(ayse.id, { ...location, recordedAt: ago(-0.5) })).resolves.toEqual({ updated: true });
    await expect(service.findNearby(unlocated.id, 5000)).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(service.findNearby(2147483647, 5000)).rejects.toMatchObject({ error: { statusCode: 404 } });
    await db.getRepository(WorkforceUserLocation).clear();
    await expect(service.findNearby(located.id, 5000)).resolves.toEqual([]);
  });

  it('başarılı, yavaş ve hatalı konum sorgusunda koordinatları gizler', async () => {
    const reading = { lat: 41.1234567, lng: 29.7654321, recordedAt: ago(0) };
    await service.record(ayse.id, reading);
    await service.findLive();
    await service.findNearby(located.id, 5000);
    logger.logQuerySlow(50, `${STAFF_LOCATION_QUERY} SELECT $1`, [reading.lat]);
    // Hatalı tarih, PostgreSQL’in hata mesajına girdi değerini eklemesini sağlar.
    await expect(service.record(ayse.id, { ...reading, recordedAt: '41.1234567' }))
      .rejects.toMatchObject({ error: { statusCode: 500, message: 'Personel konum sorgusu başarısız' } });

    const output = JSON.stringify(logger.entries);
    expect(output).toContain(STAFF_LOCATION_QUERY);
    expect(output).toContain('Personel konum sorgusu başarısız');
    expect(output).toContain('query-slow');
    expect(output).not.toContain('41.1234567');
    expect(output).not.toContain('29.7654321');
  });
});
