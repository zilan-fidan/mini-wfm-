import { CreateInventoryGraphOutbox1797200000000 } from '../migrations/CreateInventoryGraphOutbox1797200000000';
import { Account } from '../account/entities/account.entity';
import { CreateWorkOrderMaterial1797100000000 } from '../migrations/CreateWorkOrderMaterial1797100000000';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderMaterial } from '../work-orders/materials/work-order-material.entity';
import { WorkOrderMaterialsController } from '../work-orders/materials/work-order-materials.controller';
import { WorkOrderMaterialsService } from '../work-orders/materials/work-order-materials.service';
import { DataSource, getMetadataArgsStorage, type QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { OutboxEvent } from '../events/outbox-event.entity';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import type { WorkOrderEventsPublisher } from '../events/work-order-events.publisher';
import { CreateWorkOrderOutbox1795600000000 } from '../migrations/CreateWorkOrderOutbox1795600000000';
import { CreateStockMovements1797000000000 } from '../migrations/CreateStockMovements1797000000000';
import { CreateInventoryDefinitions1796800000000 } from '../migrations/CreateInventoryDefinitions1796800000000';
import { CreateInventoryStockBalance1796900000000 } from '../migrations/CreateInventoryStockBalance1796900000000';
import { seedInventoryDemo } from '../seed/inventory-demo';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { InventoryController } from './inventory.controller';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement, Warehouse, WarehouseLink } from './inventory.entity';
import { InventoryService } from './inventory.service';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';

describe('Envanter tanımları (PostgreSQL/PostGIS)', () => {
  const schema = `inventory_test_${process.pid}_${Date.now()}`;
  const migration = new CreateInventoryDefinitions1796800000000();
  let db: DataSource;
  let inventory: InventoryController;
  let stock: StockController;
  let workMaterials: WorkOrderMaterialsController;
  const context = new CorrelationContextService();
  let byCode: Map<string, number>;

  beforeAll(async () => {
    const entities = [Warehouse, WarehouseLink, Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement, OutboxEvent, Team, WorkforceUser, WorkOrder, WorkOrderMaterial, Account];
    const tables = getMetadataArgsStorage().tables.filter(({ target }) => entities.some((entity) => entity === target));
    const schemas = tables.map(({ schema }) => schema);
    tables.forEach((table) => { table.schema = schema; });
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.INVENTORY_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities, namingStrategy: new SnakeNamingStrategy(), installExtensions: false,
      }).initialize();
    } finally {
      tables.forEach((table, index) => { table.schema = schemas[index]; });
    }
    await db.query(`
      CREATE SCHEMA "${schema}";
      CREATE TABLE "${schema}".account (id integer PRIMARY KEY);
      INSERT INTO "${schema}".account VALUES (1);
      CREATE TABLE "${schema}".work_order (
        id integer PRIMARY KEY, code varchar NOT NULL, title varchar NOT NULL, version integer DEFAULT 1,
        status varchar NOT NULL, team_id integer
      );
      CREATE TABLE "${schema}".team (
        id serial PRIMARY KEY, name varchar(200) NOT NULL UNIQUE, description text,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const migrationRunner = {
      query: (sql: string) => db.query(sql.replaceAll('workforce.', `"${schema}".`)),
    } as QueryRunner;
    await migration.up(migrationRunner);
    await new CreateInventoryStockBalance1796900000000().up(migrationRunner);
    inventory = new InventoryController(new InventoryService(db));
    await db.transaction(seedInventoryDemo);
    byCode = new Map((await inventory.listMaterials()).map(({ code, id }) => [code, id]));
    await db.query(`
      INSERT INTO "${schema}".stock_balance (warehouse_id, material_id, quantity)
      SELECT id, $1, 2 FROM "${schema}".warehouse WHERE code = 'ARAC-1'
    `, [id('EK-02')]);
    await new CreateStockMovements1797000000000().up(migrationRunner);
    await new CreateWorkOrderOutbox1795600000000().up(migrationRunner);
    const publisher = { publishOne: jest.fn() } as unknown as WorkOrderEventsPublisher;
    await new CreateWorkOrderMaterial1797100000000().up(migrationRunner);
    await new CreateInventoryGraphOutbox1797200000000().up(migrationRunner);
    const outbox = new WorkOrderOutbox(db, context, publisher);
    const stockService = new StockService(db, outbox);
    stock = new StockController(stockService, context);
    workMaterials = new WorkOrderMaterialsController(new WorkOrderMaterialsService(db, outbox), stockService, context);
  });

  afterAll(async () => {
    if (!db?.isInitialized) return;
    try {
      await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await db.destroy();
    }
  });

  const id = (code: string) => byCode.get(code)!;

  it('demo seed tekrarında depo, bağlantı, bileşen ve muadil çoğalmaz', async () => {
    await db.transaction(seedInventoryDemo);
    const warehouses = await inventory.listWarehouses();
    expect(warehouses.map(({ code }) => code)).toEqual(['ARAC-1', 'BOLGE-B', 'BOLGE-K', 'MERKEZ']);
    const ids = new Map(warehouses.map(({ code, id: warehouseId }) => [code, warehouseId]));
    const links = await db.manager.find(WarehouseLink);
    expect(links).toHaveLength(5);
    expect(links).toContainEqual({ fromWarehouseId: ids.get('MERKEZ'), toWarehouseId: ids.get('ARAC-1'), transferHours: 6 });
    expect(links).not.toContainEqual(expect.objectContaining({ fromWarehouseId: ids.get('ARAC-1'), toWarehouseId: ids.get('MERKEZ') }));
    expect(await inventory.listMaterials()).toHaveLength(6);
    expect(await db.manager.count(MaterialComponent)).toBe(4);
    expect(await inventory.listSubstitutes(id('EK-01'))).toEqual([{ materialId: id('EK-01'), substituteId: id('EK-02') }]);
  });

  it('adet için kesirli miktarı reddeder, metre için kabul eder', async () => {
    await expect(inventory.replaceComponents({
      id: id('KIT-KNK'), components: [{ componentId: id('KNK-01'), quantity: 2.5 }],
    })).rejects.toMatchObject({ error: { statusCode: 400 } });
    const fiberComponents = [
      { componentId: id('KIT-KNK'), quantity: 2 },
      { componentId: id('FBR-01'), quantity: 12.5 },
    ];
    const original = await inventory.listComponents(id('KIT-FBR'));
    try {
      await inventory.replaceComponents({ id: id('KIT-FBR'), components: fiberComponents });
      expect(await inventory.listComponents(id('KIT-FBR'))).toContainEqual({
        kitId: id('KIT-FBR'), componentId: id('FBR-01'), quantity: 12.5,
      });
    } finally {
      await inventory.replaceComponents({ id: id('KIT-FBR'), components: original });
    }
  });

  it('doğrudan ve dolaylı döngüleri PostgreSQL sorgusuyla engeller, mevcut bileşenlere dokunmaz', async () => {
    const before = await inventory.listComponents(id('KIT-KNK'));
    for (const [kit, child] of [['KIT-KNK', 'KIT-FBR'], ['KIT-FBR', 'KIT-FBR']]) {
      await expect(inventory.replaceComponents({
        id: id(kit), components: [{ componentId: id(child), quantity: 1 }],
      })).rejects.toMatchObject({ error: { statusCode: 409, message: 'Malzeme ağacında döngü oluşur' } });
    }
    expect(await inventory.listComponents(id('KIT-KNK'))).toEqual(before);
  });

  it('eşzamanlı zıt bağlantılar döngü oluşturamaz', async () => {
    const a = await inventory.createMaterial({ code: 'TEST-A', name: 'Kit A', unit: 'PIECE', isKit: true, active: true });
    const b = await inventory.createMaterial({ code: 'TEST-B', name: 'Kit B', unit: 'PIECE', isKit: true, active: true });
    const results = await Promise.allSettled([
      inventory.replaceComponents({ id: a.id, components: [{ componentId: b.id, quantity: 1 }] }),
      inventory.replaceComponents({ id: b.id, components: [{ componentId: a.id, quantity: 1 }] }),
    ]);
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results).toContainEqual(expect.objectContaining({
      status: 'rejected', reason: expect.objectContaining({ error: { statusCode: 409, message: 'Malzeme ağacında döngü oluşur' } }),
    }));
  });

  it('aynı ekibe ikinci araç deposu açmaz ve bölge deposu için konum ister', async () => {
    const team = await db.manager.findOneByOrFail(Team, { name: 'Saha Ekibi 1' });
    await expect(inventory.createWarehouse({
      code: 'ARAC-2', name: 'İkinci araç', type: 'VEHICLE', teamId: team.id, active: true, location: null,
    })).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(inventory.createWarehouse({
      code: 'BOLGE-X', name: 'Bölge', type: 'REGIONAL', teamId: null, active: true, location: null,
    })).rejects.toMatchObject({ error: { statusCode: 400 } });
  });

  it('bağlantı sınırlarını, yönü ve benzersizliği uygular', async () => {
    const [from, to] = await Promise.all([
      db.manager.findOneByOrFail(Warehouse, { code: 'ARAC-1' }),
      db.manager.findOneByOrFail(Warehouse, { code: 'MERKEZ' }),
    ]);
    const key = { fromWarehouseId: from.id, toWarehouseId: to.id };
    await expect(inventory.createLink({ ...key, transferHours: 72.1 })).rejects.toMatchObject({ error: { statusCode: 400 } });
    await expect(inventory.createLink({ ...key, toWarehouseId: from.id, transferHours: 1 })).rejects
      .toMatchObject({ error: { statusCode: 400 } });
    await expect(inventory.createLink({ ...key, transferHours: 0.5 })).resolves.toMatchObject({ transferHours: 0.5 });
    await expect(inventory.createLink({ ...key, transferHours: 1 })).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(inventory.updateLink({ ...key, transferHours: 72 })).resolves.toMatchObject({ transferHours: 72 });
    await inventory.deleteLink(key);
    await expect(inventory.getLink(key)).rejects.toMatchObject({ error: { statusCode: 404 } });
  });

  it('kitte kullanılan malzemeyi silmez, pasife alır ve kendine muadili reddeder', async () => {
    await expect(inventory.deleteMaterial(id('KNK-01'))).rejects.toMatchObject({ error: { statusCode: 409 } });
    await expect(inventory.updateMaterial({ id: id('KNK-01'), input: { active: false } })).resolves.toMatchObject({ active: false });
    expect(() => inventory.replaceSubstitutes({ id: id('EK-01'), substituteIds: [id('EK-01')] }))
      .toThrow(expect.objectContaining({ error: { statusCode: 400, message: 'Malzeme kendisine muadil olamaz' } }));
  });

  it('depo konumunu ve kit dışındaki malzeme ilişkilerini CRUD üzerinden saklar', async () => {
    const location = { lat: 41.025, lng: 29.017 };
    const depot = await inventory.createWarehouse({
      code: 'TEST-WH', name: 'Test deposu', type: 'REGIONAL', teamId: null, active: true, location,
    });
    await expect(inventory.getWarehouse(depot.id)).resolves.toMatchObject({ location });
    await expect(inventory.updateWarehouse({ id: depot.id, input: { active: false } })).resolves
      .toMatchObject({ active: false, location });
    await inventory.deleteWarehouse(depot.id);
    await expect(inventory.getWarehouse(depot.id)).rejects.toMatchObject({ error: { statusCode: 404 } });

    const material = await inventory.createMaterial({ code: 'TEST-MAT', name: 'Test malzemesi', unit: 'KG', isKit: false, active: true });
    await inventory.replaceSubstitutes({ id: material.id, substituteIds: [id('EK-01'), id('EK-02')] });
    await inventory.replaceSubstitutes({ id: material.id, substituteIds: [id('EK-02')] });
    await expect(inventory.listSubstitutes(material.id)).resolves.toEqual([{ materialId: material.id, substituteId: id('EK-02') }]);
    await inventory.replaceSubstitutes({ id: material.id, substituteIds: [] });
    await expect(inventory.listSubstitutes(material.id)).resolves.toEqual([]);
    await inventory.deleteMaterial(material.id);
    await expect(inventory.getMaterial(material.id)).rejects.toMatchObject({ error: { statusCode: 404 } });
  });

  it('pozitif bakiyesi olan bağımsız malzemeyi silmez, sıfır bakiyeye inince siler', async () => {
    const material = await inventory.createMaterial({
      code: 'STOCK-TEST', name: 'Stok test malzemesi', unit: 'METER', isKit: false, active: true,
    });
    const warehouse = await db.manager.findOneByOrFail(Warehouse, { code: 'MERKEZ' });
    const key = { warehouseId: warehouse.id, materialId: material.id };
    await db.manager.insert(StockBalance, { ...key, quantity: 0.0004 });

    await expect(inventory.deleteMaterial(material.id)).rejects.toMatchObject({
      error: { statusCode: 409, message: 'Stoklu malzeme silinemez, pasife alınabilir' },
    });
    // FK, ön kontrolden sonra eklenmiş olabilecek bir stok satırını da korur.
    await expect(db.manager.delete(Material, material.id)).rejects.toMatchObject({
      driverError: { code: '23503', constraint: 'fk_stock_balance_material' },
    });
    await expect(inventory.updateMaterial({ id: material.id, input: { active: false } }))
      .resolves.toMatchObject({ active: false });
    expect(await db.manager.findOneBy(StockBalance, key)).toMatchObject({ quantity: 0.0004 });

    await db.manager.delete(StockBalance, key);
    await expect(inventory.deleteMaterial(material.id)).resolves.toBeUndefined();
  });

  const asAdmin = <T>(fn: () => T) => context.run({
    correlationId: 'stock-integration', startedAt: performance.now(),
    actor: { id: 1, role: 'ADMIN', username: 'fixture' },
  }, fn);

  const warehouse = (code: string) => db.manager.findOneByOrFail(Warehouse, { code });

  function ledgerMismatches(materialId: number) {
    return db.query(`
      WITH ledger AS (
        SELECT warehouse_id, SUM(delta) AS quantity
        FROM (
          SELECT to_warehouse_id AS warehouse_id, quantity AS delta
          FROM "${schema}".stock_movement WHERE material_id = $1 AND to_warehouse_id IS NOT NULL
          UNION ALL
          SELECT from_warehouse_id AS warehouse_id, -quantity AS delta
          FROM "${schema}".stock_movement WHERE material_id = $1 AND from_warehouse_id IS NOT NULL
        ) movements
        GROUP BY warehouse_id
      ), balances AS (
        SELECT warehouse_id, quantity FROM "${schema}".stock WHERE material_id = $1
      )
      SELECT COALESCE(ledger.warehouse_id, balances.warehouse_id) AS "warehouseId"
      FROM ledger FULL JOIN balances USING (warehouse_id)
      WHERE ledger.quantity IS DISTINCT FROM balances.quantity
    `, [materialId]);
  }

  async function expectLedgerBalance(materialId: number) {
    expect(await ledgerMismatches(materialId)).toEqual([]);
  }

  it('migration eski bakiyeyi korur ve açılış hareketiyle deftere işler', async () => {
    const materialId = id('EK-02');
    expect(await db.manager.findOneBy(StockBalance, { materialId })).toMatchObject({ quantity: 2, version: 1 });
    expect(await db.manager.findOneBy(StockMovement, { materialId })).toMatchObject({ type: 'IN', quantity: 2, actorId: null });
    await expectLedgerBalance(materialId);
  });

  it('çıkış ve transfer örneklerini atomik uygular, hareketi ve olayları yazar', async () => {
    const vehicle = await warehouse('ARAC-1');
    const central = await warehouse('MERKEZ');
    const materialId = id('KNK-01');
    await asAdmin(() => stock.stockIn({ warehouseId: vehicle.id, materialId, quantity: 5 }));
    await asAdmin(() => stock.stockIn({ warehouseId: central.id, materialId, quantity: 100 }));
    const out = (quantity: number) => asAdmin(() => stock.stockOut({ warehouseId: vehicle.id, materialId, quantity, note: 'Saha' }));
    await expect(out(3)).resolves.toMatchObject({ balances: [{ warehouseId: vehicle.id, quantity: 2, version: 2 }] });
    await expect(out(3)).rejects.toMatchObject({
      error: { statusCode: 409, message: "Yetersiz stok: ARAC-1'de 2 adet KNK-01 var, 3 istendi" },
    });
    const transfer = (fromWarehouseId: number, toWarehouseId: number, quantity: number) => asAdmin(() =>
      stock.transfer({ fromWarehouseId, toWarehouseId, materialId, quantity }));
    await expect(transfer(vehicle.id, central.id, 3)).rejects.toMatchObject({ error: { statusCode: 409 } });
    expect(await db.manager.findOneBy(StockBalance, { materialId, warehouseId: central.id })).toMatchObject({ quantity: 100, version: 1 });
    await expect(transfer(central.id, vehicle.id, 10)).resolves.toMatchObject({
      movement: { type: 'TRANSFER', quantity: 10, actorId: 1 },
      balances: expect.arrayContaining([
        expect.objectContaining({ warehouseId: central.id, quantity: 90, version: 2 }),
        expect.objectContaining({ warehouseId: vehicle.id, quantity: 12, version: 3 }),
      ]),
    });
    await expect(transfer(vehicle.id, vehicle.id, 1)).rejects.toMatchObject({ error: { statusCode: 400 } });
    const movements = await stock.movements({ materialId, warehouseId: vehicle.id, type: 'TRANSFER' });
    expect(movements.total).toBe(1);
    const found = await stock.list({ warehouseId: vehicle.id, search: 'knk-01', limit: 1 });
    expect(found).toMatchObject({ total: 1, items: [{ materialId, quantity: 12, version: 3, code: 'KNK-01' }] });
    const events = (await db.manager.find(OutboxEvent)).map(({ payload }) => payload)
      .filter((event) => event.eventType === 'stockChanged' && event.materialId === materialId);
    expect(events).toHaveLength(5);
    expect(events).toContainEqual(expect.objectContaining({ warehouseId: vehicle.id, quantity: 12, version: 3 }));
    await expect(db.manager.update(StockMovement, movements.items[0].id, { note: 'değişiklik' })).rejects
      .toThrow('Stok hareketi değiştirilemez veya silinemez');
    await expect(db.manager.delete(StockMovement, movements.items[0].id)).rejects
      .toThrow('Stok hareketi değiştirilemez veya silinemez');
    await expectLedgerBalance(materialId);
  });

  it('sıfır stokları arama sonuçlarından sayfalamadan önce gizler', async () => {
    const { id: warehouseId } = await warehouse('ARAC-1');
    const { id: zeroId } = await inventory.createMaterial({
      code: 'ZERO-FILTER-A', name: 'Sıfır stok', unit: 'PIECE', isKit: false, active: true,
    });
    const { id: positiveId } = await inventory.createMaterial({
      code: 'ZERO-FILTER-B', name: 'Pozitif stok', unit: 'PIECE', isKit: false, active: true,
    });
    await asAdmin(() => stock.stockIn({ warehouseId, materialId: zeroId, quantity: 1 }));
    await asAdmin(() => stock.stockOut({ warehouseId, materialId: zeroId, quantity: 1, note: 'Filtre testi' }));
    await asAdmin(() => stock.stockIn({ warehouseId, materialId: positiveId, quantity: 2 }));
    const input = { warehouseId, search: 'zero-filter', limit: 1 };

    await expect(stock.list(input)).resolves.toMatchObject({ total: 2, items: [{ materialId: zeroId, quantity: 0 }] });
    await expect(stock.list({ ...input, hideZero: true })).resolves.toMatchObject({
      total: 1, items: [{ materialId: positiveId, quantity: 2 }],
    });
  });

  it('20 eşzamanlı çıkışta yalnızca stok kadar başarılı olur', async () => {
    const vehicle = await warehouse('ARAC-1');
    const material = await inventory.createMaterial({ code: 'RACE', name: 'Eşzamanlı stok', unit: 'PIECE', isKit: false, active: true });
    const warehouseId = vehicle.id;
    const materialId = material.id;
    await asAdmin(() => stock.stockIn({ warehouseId, materialId, quantity: 5 }));
    const results = await Promise.allSettled(Array.from({ length: 20 }, () =>
      asAdmin(() => stock.stockOut({ warehouseId, materialId, quantity: 1, note: 'Eşzamanlı çıkış' }))));
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(5);
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(15);
    for (const result of rejected) expect(result.reason).toMatchObject({ error: { statusCode: 409 } });
    expect(await db.manager.findOneBy(StockBalance, { warehouseId, materialId })).toMatchObject({ quantity: 0, version: 6 });
    expect(await db.manager.countBy(StockMovement, { materialId, type: 'OUT' })).toBe(5);
    await expectLedgerBalance(materialId);
  });

  it('kitsiz stok kuralını ve çıkış notunu uygular, ilk transferde hedef satırını oluşturur', async () => {
    const vehicle = await warehouse('ARAC-1');
    const central = await warehouse('MERKEZ');
    const materialId = id('EK-02');
    await expect(asAdmin(() => stock.stockIn({ warehouseId: vehicle.id, materialId: id('KIT-FBR'), quantity: 1 })))
      .rejects.toMatchObject({ error: { statusCode: 400 } });
    await expect(asAdmin(() => stock.stockOut({ warehouseId: vehicle.id, materialId, quantity: 1, note: ' ' })))
      .rejects.toMatchObject({ error: { statusCode: 400 } });
    await expect(asAdmin(() => stock.transfer({
      fromWarehouseId: vehicle.id, toWarehouseId: central.id, materialId, quantity: 1,
    }))).resolves.toMatchObject({ balances: expect.arrayContaining([
      expect.objectContaining({ warehouseId: central.id, quantity: 1, version: 1 }),
    ]) });
    await expectLedgerBalance(materialId);
  });

  it('gösterim: koşulsuz oku-yaz aynı stok için 20 sahte başarı ve kayıp güncelleme üretir', async () => {
    // İki aşama tüm istemcilerin ilk değeri yazmadan önce okumasını garanti eder.
    const table = `"${schema}".unsafe_stock_demo`;
    await db.query(`CREATE TABLE ${table} (quantity integer NOT NULL CHECK (quantity >= 0))`);
    await db.query(`INSERT INTO ${table} VALUES (5)`);
    const snapshots: { quantity: number }[][] = await Promise.all(
      Array.from({ length: 20 }, () => db.query(`SELECT quantity FROM ${table}`)),
    );
    const writes = await Promise.all(snapshots.map(([{ quantity }]) =>
      db.query(`UPDATE ${table} SET quantity = $1 RETURNING quantity`, [quantity - 1])));
    const [{ quantity }] = await db.query(`SELECT quantity FROM ${table}`);
    expect(writes).toHaveLength(20);
    expect(quantity).toBe(4);
  });

  it('kesirli bakiyeyi ve sıfıra inen hareket geçmişini birim değişikliğinden korur', async () => {
    const { id: warehouseId } = await warehouse('MERKEZ');
    const material = await inventory.createMaterial({ code: 'UNIT-TEST', name: 'Birim testi', unit: 'METER', isKit: false, active: true });
    const materialId = material.id;
    const input = { warehouseId, materialId, quantity: 0.5 };
    await asAdmin(() => stock.stockIn(input));
    const changeUnit = () => inventory.updateMaterial({ id: materialId, input: { unit: 'PIECE' } });
    await expect(changeUnit()).rejects.toMatchObject({ error: { statusCode: 409 } });
    await asAdmin(() => stock.stockOut({ ...input, note: 'Bakiye sıfırlandı' }));
    await db.manager.delete(StockBalance, { warehouseId, materialId });
    await expect(changeUnit()).rejects.toMatchObject({ error: { statusCode: 409 } });
  });

  it('güvenli miktar sınırını ve toplam bakiye taşmasında transferin geri alınmasını doğrular', async () => {
    const central = await warehouse('MERKEZ');
    const vehicle = await warehouse('ARAC-1');
    const material = await inventory.createMaterial({ code: 'LIMIT-TEST', name: 'Miktar sınırı', unit: 'METER', isKit: false, active: true });
    const materialId = material.id;
    for (const quantity of [Number.MAX_SAFE_INTEGER + 1, 0.0000001]) {
      await expect(asAdmin(() => stock.stockIn({ warehouseId: central.id, materialId, quantity })))
        .rejects.toMatchObject({ error: { statusCode: 400 } });
    }
    await asAdmin(() => stock.stockIn({ warehouseId: central.id, materialId, quantity: 0.000001 }));
    await asAdmin(() => stock.stockIn({ warehouseId: vehicle.id, materialId, quantity: 1_000_000_000 }));
    await expect(asAdmin(() => stock.transfer({
      fromWarehouseId: central.id, toWarehouseId: vehicle.id, materialId, quantity: 0.000001,
    }))).rejects.toMatchObject({ error: { statusCode: 409 } });
    expect(await db.manager.findOneBy(StockBalance, { warehouseId: central.id, materialId }))
      .toMatchObject({ quantity: 0.000001, version: 1 });
    await expectLedgerBalance(materialId);
  });

  it('hareketi olan ama stok satırı olmayan depoyu mutabakatta yakalar', async () => {
    const { id: warehouseId } = await warehouse('MERKEZ');
    const material = await inventory.createMaterial({ code: 'LEDGER-TEST', name: 'Mutabakat testi', unit: 'METER', isKit: false, active: true });
    const materialId = material.id;
    await asAdmin(() => stock.stockIn({ warehouseId, materialId, quantity: 0.000001 }));
    await db.manager.delete(StockBalance, { warehouseId, materialId });
    expect(await ledgerMismatches(materialId)).toEqual([{ warehouseId }]);
  });

  it('açık iş emrinin planını tamamen değiştirir, atanınca reddeder ve plan olayını yazar', async () => {
    const workOrderId = 11;
    await db.query(`INSERT INTO "${schema}".work_order (id, code, title, status) VALUES (11, 'İE-11', 'Plan', 'OPEN')`);
    await asAdmin(() => workMaterials.replace({ workOrderId, materials: [{ materialId: id('KIT-FBR'), quantity: 3 }] }));
    const materials = [{ materialId: id('KNK-01'), quantity: 2 }];
    await asAdmin(() => workMaterials.replace({ workOrderId, materials }));
    expect(await workMaterials.list(workOrderId)).toEqual([{ workOrderId, ...materials[0] }]);
    await db.query(`UPDATE "${schema}".work_order SET status = 'ASSIGNED' WHERE id = 11`);
    await expect(asAdmin(() => workMaterials.replace({ workOrderId, materials: [] })))
      .rejects.toMatchObject({ error: { statusCode: 409 } });
    expect((await db.manager.find(OutboxEvent)).map(({ payload }) => payload)).toContainEqual(expect.objectContaining({
      eventType: 'workOrderMaterialsChanged', workOrder: expect.objectContaining({ id: workOrderId }), reason: 'PLAN_UPDATED', materials,
    }));
  });

  it('İE-12 için eksik kit tüketimini geri alır, yeterli stokta her parçaya bir CONSUME yazar', async () => {
    const vehicle = await warehouse('ARAC-1');
    const warehouseId = vehicle.id;
    const workOrderId = 12;
    await db.query(
      `INSERT INTO "${schema}".work_order (id, code, title, status, team_id) VALUES (12, 'İE-12', 'Montaj', 'ASSIGNED', $1)`,
      [vehicle.teamId],
    );
    const levels = [['KNK-01', 12], ['EK-01', 1], ['FBR-01', 100]] as const;
    for (const [code, quantity] of levels) {
      const materialId = id(code);
      const current = (await db.manager.findOneBy(StockBalance, { warehouseId, materialId }))?.quantity ?? 0;
      if (current < quantity) await asAdmin(() => stock.stockIn({ warehouseId, materialId, quantity: quantity - current }));
      if (current > quantity) await asAdmin(() => stock.stockOut({ warehouseId, materialId, quantity: current - quantity, note: 'Tüketim testi hazırlığı' }));
    }
    const consume = () => asAdmin(() => workMaterials.consume({ workOrderId, materialId: id('KIT-FBR'), quantity: 1 }));
    const balances = () => Promise.all(levels.map(([code]) => db.manager.findOneByOrFail(StockBalance, { warehouseId, materialId: id(code) })));

    const before = await balances();
    const outboxCount = await db.manager.count(OutboxEvent);
    await expect(consume()).rejects.toMatchObject({
      error: { statusCode: 409, message: "Yetersiz stok: ARAC-1'de 1 adet EK-01 var, 2 gerekli" },
    });
    expect(await balances()).toEqual(before);
    expect(await db.manager.countBy(StockMovement, { workOrderId })).toBe(0);
    expect(await db.manager.count(OutboxEvent)).toBe(outboxCount);

    await asAdmin(() => stock.stockIn({ warehouseId, materialId: id('EK-01'), quantity: 2 }));
    const result = await consume();
    expect(result.movements).toHaveLength(3);
    expect((await balances()).map(({ quantity }) => quantity)).toEqual([4, 1, 50]);
    const moves = await db.manager.findBy(StockMovement, { workOrderId });
    expect(moves).toEqual(expect.arrayContaining(levels.map(([code], index) => expect.objectContaining({
      type: 'CONSUME', materialId: id(code), fromWarehouseId: warehouseId, quantity: [8, 2, 50][index], actorId: 1,
    }))));
    expect(moves).toHaveLength(3);

    const usage = await stock.movements({ workOrderId, type: 'CONSUME', page: 1, limit: 2 });
    expect(usage).toMatchObject({ total: 3, page: 1, limit: 2 });
    expect(usage.items.map(({ id }) => id)).toEqual(moves.map(({ id }) => id).sort((a, b) => b - a).slice(0, 2));
    await expect(stock.movements({ workOrderId: 2147483647, type: 'CONSUME' }))
      .resolves.toMatchObject({ total: 0, items: [] });
  });

  it('açık iş emrinde ve araç deposu bulunmayan ekipte tüketime izin vermez', async () => {
    await db.query(`
      INSERT INTO "${schema}".work_order (id, code, title, status)
      VALUES (13, 'İE-13', 'Açık', 'OPEN'), (14, 'İE-14', 'Araçsız', 'IN_PROGRESS')
    `);
    for (const workOrderId of [13, 14]) {
      await expect(asAdmin(() => workMaterials.consume({ workOrderId, materialId: id('KNK-01'), quantity: 1 })))
        .rejects.toMatchObject({ error: { statusCode: 409 } });
    }
  });

  it('stok hareketi olmasa da iş emri planı varken malzemenin birimini korur', async () => {
    const material = await inventory.createMaterial({
      code: 'PLAN-UNIT', name: 'Plan birimi', unit: 'METER', isKit: false, active: true,
    });
    const workOrderId = 15;
    await db.query(`
      INSERT INTO "${schema}".work_order (id, code, title, status) VALUES (15, 'İE-15', 'Plan birimi', 'OPEN')
    `);
    const line = { materialId: material.id, quantity: 0.5 };
    await asAdmin(() => workMaterials.replace({ workOrderId, materials: [line] }));

    const changeUnit = () => inventory.updateMaterial({ id: material.id, input: { unit: 'PIECE' } });
    await expect(changeUnit()).rejects.toMatchObject({
      error: { statusCode: 409, message: 'İş emri planında kullanılan malzemenin birimi değiştirilemez' },
    });
    await expect(workMaterials.list(workOrderId)).resolves.toEqual([{ workOrderId, ...line }]);
    await asAdmin(() => workMaterials.replace({ workOrderId, materials: [] }));
    await expect(changeUnit()).resolves.toMatchObject({ unit: 'PIECE' });
  });

  it('kit açılımında temsil edilemeyen miktarı hiçbir stok veya hareket yazmadan reddeder', async () => {
    const vehicle = await warehouse('ARAC-1');
    const createMaterial = (code: string, isKit: boolean) =>
      inventory.createMaterial({ code, name: code, unit: 'METER', isKit, active: true });
    const leaf = await createMaterial('PRECISION-LEAF', false);
    const inner = await createMaterial('PRECISION-INNER', true);
    const root = await createMaterial('PRECISION-ROOT', true);
    await inventory.replaceComponents({ id: inner.id, components: [{ componentId: leaf.id, quantity: 0.0001 }] });
    await inventory.replaceComponents({ id: root.id, components: [
      { componentId: leaf.id, quantity: 1_000_000_000 }, { componentId: inner.id, quantity: 0.0001 },
    ] });
    const key = { warehouseId: vehicle.id, materialId: leaf.id };
    await asAdmin(() => stock.stockIn({ ...key, quantity: 1_000_000_000 }));
    const workOrderId = 16;
    await db.query(
      `INSERT INTO "${schema}".work_order (id, code, title, status, team_id) VALUES (16, 'İE-16', 'Hassasiyet', 'ASSIGNED', $1)`,
      [vehicle.teamId],
    );
    const before = await db.manager.findOneByOrFail(StockBalance, key);
    const outboxCount = await db.manager.count(OutboxEvent);
    await expect(asAdmin(() => workMaterials.consume({ workOrderId, materialId: root.id, quantity: 1 })))
      .rejects.toMatchObject({ error: { statusCode: 400 } });
    expect(await db.manager.findOneBy(StockBalance, key)).toEqual(before);
    expect(await db.manager.countBy(StockMovement, { workOrderId })).toBe(0);
    expect(await db.manager.count(OutboxEvent)).toBe(outboxCount);
  });

  it('graf kuyruğuna son stok miktarını yazar, başarısız çıkış için olay eklemez', async () => {
    const vehicle = await warehouse('ARAC-1');
    const material = await inventory.createMaterial({ code: 'GRAPH-STOCK', name: 'Graf stok testi', unit: 'PIECE', isKit: false, active: true });
    const key = `stock:${vehicle.id}:${material.id}`;
    const input = { warehouseId: vehicle.id, materialId: material.id, quantity: 1 };
    await asAdmin(() => stock.stockIn(input));
    await expect(asAdmin(() => stock.stockOut({ ...input, quantity: 2, note: 'Yetersiz' })))
      .rejects.toMatchObject({ error: { statusCode: 409 } });
    const events = await db.query(`
      SELECT kind, payload FROM "${schema}".inventory_graph_outbox WHERE entity_key = $1
    `, [key]);
    const [exported] = await db.query(`
      SELECT kind, payload FROM "${schema}".inventory_graph_snapshot WHERE entity_key = $1
    `, [key]);
    expect(events).toEqual([{ kind: 'stockChanged', payload: { ...input, version: 1 } }]);
    expect(events[0]).toEqual(exported);
  });
});
