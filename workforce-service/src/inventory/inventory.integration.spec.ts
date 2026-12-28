import { DataSource, getMetadataArgsStorage, type QueryRunner } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { CreateInventoryDefinitions1796800000000 } from '../migrations/CreateInventoryDefinitions1796800000000';
import { CreateInventoryStockBalance1796900000000 } from '../migrations/CreateInventoryStockBalance1796900000000';
import { seedInventoryDemo } from '../seed/inventory-demo';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { InventoryController } from './inventory.controller';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, Warehouse, WarehouseLink } from './inventory.entity';
import { InventoryService } from './inventory.service';

describe('Envanter tanımları (PostgreSQL/PostGIS)', () => {
  const schema = `inventory_test_${process.pid}_${Date.now()}`;
  const migration = new CreateInventoryDefinitions1796800000000();
  let db: DataSource;
  let inventory: InventoryController;
  let byCode: Map<string, number>;

  beforeAll(async () => {
    const entities = [Warehouse, WarehouseLink, Material, MaterialComponent, MaterialSubstitute, StockBalance, Team, WorkforceUser];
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
    await inventory.replaceComponents({ id: id('KIT-FBR'), components: fiberComponents });
    expect(await inventory.listComponents(id('KIT-FBR'))).toContainEqual({
      kitId: id('KIT-FBR'), componentId: id('FBR-01'), quantity: 12.5,
    });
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
});
