const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { Neo4jContainer } = require('@testcontainers/neo4j');
const neo4j = require('neo4j-driver');
const { parseEvent, snapshotContains } = require('../dist/graph-event');
const { GraphProjection } = require('../dist/graph-projection');
const { InventoryQueries } = require('../dist/inventory-queries');

let container;
let driver;
let graph;
const password = 'graph-test-password';
const record = (kind, key, data) => ({ kind, key, data });
const warehouse = (id, code, type, other = {}) => record('warehouseChanged', 'warehouse:' + id, { id, code, type, ...other });
const material = (id, code, isKit = false) => record('materialChanged', 'material:' + id, { id, code, unit: 'PIECE', isKit });
const stock = (version, quantity) => record('stockChanged', 'stock:2:1', { warehouseId: 2, materialId: 1, version, quantity });
const order = (status, materials = []) => record('workOrderMaterialsChanged', 'workOrder:12', { id: 12, code: 'IE-12', status, materials });

before(async () => {
  container = await new Neo4jContainer('neo4j:5').withPassword(password).start();
  driver = neo4j.driver(container.getBoltUri(), neo4j.auth.basic('neo4j', password), { disableLosslessIntegers: true });
  graph = new GraphProjection(driver);
  await graph.connect();
}, { timeout: 240000 });

after(async () => {
  await driver?.close();
  await container?.stop();
});

async function query(cypher) {
  const session = driver.session();
  try {
    return (await session.run(cypher)).records.map((row) => row.toObject());
  } finally {
    await session.close();
  }
}

function apply(row, revision, transactionId = 10) {
  const event = parseEvent({ ...row, revision: String(revision), transactionId: String(transactionId) }, row.kind);
  return graph.apply(event);
}

const holds = () => query('MATCH (:Warehouse {id: 2})-[r:HOLDS]->(:Material {id: 1}) RETURN r.qty AS qty, r.version AS version');

test('stockChanged eski sürümleri ve tekrarları yok sayar, sıfır bakiyeden sonra ilişkiyi diriltmez', async () => {
  await apply(warehouse(2, 'ARAC-1', 'VEHICLE'), 1);
  await apply(material(1, 'KNK-01'), 2);
  for (const [index, [version, quantity, expected]] of [
    [3, 5, [{ qty: 5, version: 3 }]],
    [5, 2, [{ qty: 2, version: 5 }]],
    [4, 4, [{ qty: 2, version: 5 }]],
    [5, 2, [{ qty: 2, version: 5 }]],
    [6, 0, []],
    [5, 2, []],
  ].entries()) {
    await apply(stock(version, quantity), index + 3);
    assert.deepEqual(await holds(), expected);
  }
});

async function properties() {
  const nodes = await query(`
    MATCH (n) WHERE n:Warehouse OR n:Material OR n:Team OR n:WorkOrder
    RETURN labels(n)[0] AS label, properties(n) AS props ORDER BY label, n.id
  `);
  const edges = await query(`
    MATCH (a)-[r]->(b)
    RETURN labels(a)[0] AS fromLabel, a.id AS fromId, type(r) AS type,
      labels(b)[0] AS toLabel, b.id AS toId, properties(r) AS props
    ORDER BY fromLabel, fromId, type, toLabel, toId
  `);
  return { nodes, edges };
}

test('rebuild olaylarla aynı özellikleri kurar ve export anında görünmeyen işlemi kabul eder', async () => {
  const rows = [
    warehouse(1, 'MERKEZ', 'CENTRAL'),
    warehouse(2, 'ARAC-1', 'VEHICLE', { teamId: 1, active: true }),
    record('warehouseChanged', 'team:1', { id: 1, name: 'Saha Ekibi 1' }),
    material(1, 'KNK-01'),
    material(2, 'KIT-KNK', true),
    material(3, 'EK-01'),
    record('warehouseLinksChanged', 'link:1:2', { fromId: 1, toId: 2, hours: 6 }),
    record('materialComponentsChanged', 'component:2:1', { fromId: 2, toId: 1, qty: 4 }),
    record('materialSubstitutesChanged', 'substitute:1:3', { fromId: 1, toId: 3 }),
    stock(7, 15),
    order('OPEN', [{ materialId: 2, quantity: 2 }]),
  ];
  await graph.rebuild(async () => ({ snapshot: '1:1:', records: [] }));
  for (const [index, row] of rows.entries()) await apply(row, index + 1);
  const projection = await properties();
  assert.equal(projection.nodes.length, 7);
  assert.equal(projection.edges.length, 6);
  await graph.rebuild(async () => ({ snapshot: '18:20:18', records: rows }));
  assert.deepEqual(await properties(), projection);

  await apply(stock(8, 6), 12, 17);
  assert.deepEqual(await holds(), [{ qty: 15, version: 7 }]);
  await apply(stock(8, 6), 13, 18);
  assert.deepEqual(await holds(), [{ qty: 6, version: 8 }]);
  await apply(order('COMPLETED'), 14, 20);
  assert.deepEqual(await query('MATCH (:WorkOrder {id: 12})-[r:NEEDS]->() RETURN r'), []);
  assert.equal(snapshotContains('18:20:18', '18'), false);
});

test('gerçek PostgreSQL olayları ve aynı veritabanının export sonucu aynı grafı kurar', { timeout: 240000 }, async () => {
  const { GenericContainer, Wait } = require('testcontainers');
  const { inventoryGraphRecordsSql, inventoryGraphSnapshotSql } = require('../../workforce-service/src/inventory/graph/inventory-graph-export.ts');
  const migrations = [
    ['CreateInventoryDefinitions1796800000000', 'CreateInventoryDefinitions1796800000000'],
    ['CreateInventoryStockBalance1796900000000', 'CreateInventoryStockBalance1796900000000'],
    ['CreateStockMovements1797000000000', 'CreateStockMovements1797000000000'],
    ['CreateWorkOrderMaterial1797100000000', 'CreateWorkOrderMaterial1797100000000'],
    ['CreateWorkOrderOutbox1795600000000', 'CreateWorkOrderOutbox1795600000000'],
    ['CreateInventoryGraphOutbox1797200000000', 'CreateInventoryGraphOutbox1797200000000'],
    ['ProjectInventoryRelationLists1797300000000', 'ProjectInventoryRelationLists1797300000000'],
    ['ProjectAssignedWorkOrderMaterials1797400000000', 'ProjectAssignedWorkOrderMaterials1797400000000'],
    ['IndexInventoryGraphKeys1797500000000', 'IndexInventoryGraphKeys1797500000000'],
  ];

  const postgres = await new GenericContainer('postgis/postgis:16-3.7')
    .withPlatform('linux/amd64')
    .withEnvironment({ POSTGRES_PASSWORD: 'graph-postgres-test' })
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .start();
  try {
    async function sql(text) {
      const result = await postgres.exec(['psql', '-U', 'postgres', '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', text]);
      assert.equal(result.exitCode, 0, result.output);
      return result.output.trim();
    }

    await sql(`
      CREATE SCHEMA workforce;
      CREATE TABLE workforce.team (id integer PRIMARY KEY, name text NOT NULL);
      CREATE TABLE workforce.account (id integer PRIMARY KEY);
      CREATE TABLE workforce.work_order (id integer PRIMARY KEY, code text NOT NULL, status text NOT NULL, team_id integer);
    `);
    for (const [file, className] of migrations) {
      const Migration = require(`../../workforce-service/src/migrations/${file}.ts`)[className];
      await new Migration().up({ query: sql });
    }

    // Tetikleyicilerin tek kayıt araması, görünümdeki her anahtar ifadesi için indeksi kullanmalı.
    // Tablolar küçük olduğundan tam taramayı cezalandırıyoruz: ifade indeksle eşleşmiyorsa
    // planlayıcı indeksi seçemez ve aşağıdaki kontrol hangi indeksin kullanılmadığını söyler.
    const lookupPlan = await sql(`
      SET enable_seqscan = off;
      EXPLAIN (COSTS OFF) SELECT payload FROM workforce.inventory_graph_snapshot WHERE entity_key = 'stock:2:1';
    `);
    for (const index of [
      'graph_key_warehouse', 'graph_key_warehouse_links', 'graph_key_team', 'graph_key_material',
      'graph_key_material_components', 'graph_key_material_substitutes', 'graph_key_stock', 'graph_key_work_order',
    ]) {
      assert.match(lookupPlan, new RegExp(`(?:using|on) ${index}\\b`), `${index} kullanılmıyor:\n${lookupPlan}`);
    }
    await sql(`
      INSERT INTO workforce.team VALUES (1, 'Saha Ekibi 1');
      INSERT INTO workforce.warehouse (id, code, name, type, location, team_id) VALUES
        (1, 'MERKEZ', 'Merkez', 'CENTRAL', 'SRID=4326;POINT(29 41)', NULL),
        (2, 'ARAC-1', 'Araç', 'VEHICLE', NULL, 1),
        (3, 'BOLGE', 'Bölge', 'REGIONAL', 'SRID=4326;POINT(29.1 41)', NULL);
      INSERT INTO workforce.material (id, code, name, unit, is_kit) VALUES
        (1, 'KNK-01', 'Konnektör', 'PIECE', false), (2, 'KIT-KNK', 'Kit', 'PIECE', true),
        (3, 'EK-01', 'Ek kutusu', 'PIECE', false);
      INSERT INTO workforce.warehouse_link VALUES (1, 3, 4);
      INSERT INTO workforce.material_component VALUES (2, 1, 2);
      INSERT INTO workforce.material_substitute VALUES (1, 2);
      INSERT INTO workforce.stock VALUES (2, 1, 15, 7);
      INSERT INTO workforce.work_order (id, code, status) VALUES (12, 'IE-12', 'OPEN');
      INSERT INTO workforce.work_order_material VALUES (12, 2, 2);
      INSERT INTO workforce.work_order_outbox (payload)
        VALUES ('{"eventType":"workOrderMaterialsChanged","reason":"PLAN_UPDATED","workOrder":{"id":12}}');
    `);
    await sql(`
      BEGIN;
      UPDATE workforce.work_order SET status = 'ASSIGNED', team_id = 1 WHERE id = 12;
      DELETE FROM workforce.warehouse_link WHERE from_warehouse_id = 1;
      INSERT INTO workforce.warehouse_link VALUES (1, 2, 6), (1, 3, 4);
      DELETE FROM workforce.material_component WHERE kit_id = 2;
      INSERT INTO workforce.material_component VALUES (2, 1, 4), (2, 3, 1);
      DELETE FROM workforce.material_substitute WHERE material_id = 1;
      INSERT INTO workforce.material_substitute VALUES (1, 3);
      COMMIT;
    `);

    const events = JSON.parse(await sql(`
      SELECT json_agg(json_build_object('kind', kind, 'key', entity_key, 'data', payload,
        'revision', id::text, 'transactionId', transaction_id) ORDER BY id)
      FROM workforce.inventory_graph_outbox
    `));
    for (const [key, expected] of [['links:1', 2], ['components:2', 2], ['substitutes:1', 1]]) {
      const listEvents = events.filter((event) => event.key === key);
      assert.equal(listEvents.length, 2);
      assert.equal(listEvents.at(-1).data.targets.length, expected);
      assert.ok(listEvents.every((event) => event.data.targets.length > 0));
    }

    await graph.rebuild(async () => ({ snapshot: '1:1:', records: [] }));
    for (const event of events) await graph.apply(parseEvent(event, event.kind));
    const fromEvents = await properties();
    assert.equal(fromEvents.edges.filter(({ type }) => type === 'ASSIGNED_TO').length, 1);
    assert.equal(fromEvents.edges.filter(({ type }) => type === 'NEEDS').length, 1);

    const exported = JSON.parse(await sql(`
      BEGIN ISOLATION LEVEL REPEATABLE READ;
      SELECT json_build_object(
        'snapshot', (SELECT snapshot FROM (${inventoryGraphSnapshotSql}) visibility),
        'records', (SELECT json_agg(record) FROM (${inventoryGraphRecordsSql}) record)
      );
      COMMIT;
    `));
    await graph.rebuild(async () => exported);
    assert.deepEqual(await properties(), fromEvents);
    assert.equal(fromEvents.edges.filter(({ type }) => type === 'CONTAINS').length, 2);
    assert.equal(fromEvents.edges.filter(({ type }) => type === 'SHIPS_TO').length, 2);

    await Promise.all([
      sql(`BEGIN; UPDATE workforce.warehouse_link SET transfer_hours = 7
        WHERE from_warehouse_id = 1 AND to_warehouse_id = 2; SELECT pg_sleep(0.15); COMMIT;`),
      sql(`UPDATE workforce.warehouse_link SET transfer_hours = 5
        WHERE from_warehouse_id = 1 AND to_warehouse_id = 3;`),
    ]);
    const latestLinks = JSON.parse(await sql(`
      SELECT payload FROM workforce.inventory_graph_outbox WHERE entity_key = 'links:1'
      ORDER BY id DESC LIMIT 1
    `));
    assert.deepEqual(latestLinks.targets, [{ toId: 2, hours: 7 }, { toId: 3, hours: 5 }]);
  } finally {
    await postgres.stop();
  }
});

const component = (fromId, toId, qty) =>
  record('materialComponentsChanged', 'component:' + fromId + ':' + toId, { fromId, toId, qty });
const workOrder = (id, status, materialId, quantity, teamId) =>
  record('workOrderMaterialsChanged', 'workOrder:' + id, {
    id, code: 'IE-' + id, status, materials: [{ materialId, quantity }], teamId,
  });
const balance = (warehouseId, materialId, version, quantity) =>
  record('stockChanged', 'stock:' + warehouseId + ':' + materialId, { warehouseId, materialId, version, quantity });

const kitRows = [
  material(1, 'KNK-01'), material(2, 'EK-01'),
  record('materialChanged', 'material:3', { id: 3, code: 'FBR-01', unit: 'METER', isKit: false }),
  material(4, 'KIT-KNK', true), material(5, 'KIT-FBR', true),
  component(4, 1, 4), component(4, 2, 1), component(5, 4, 2), component(5, 3, 50),
];

const load = (records) => graph.rebuild(async () => ({ snapshot: '1:1:', records }));

test('BOM Neo4j sonuçları explodeKit ve elle hesaplanan miktarlarla eşleşir', async () => {
  const { explodeKit } = require('../../workforce-service/src/inventory/calc/explode-kit.ts');
  const tree = new Map([
    [4, [{ componentId: 1, quantity: 4 }, { componentId: 2, quantity: 1 }]],
    [5, [{ componentId: 4, quantity: 2 }, { componentId: 3, quantity: 50 }]],
  ]);
  await load(kitRows);
  const reads = new InventoryQueries(driver);

  for (const [id, quantity, expected] of [
    [5, 1, [[1, 8], [2, 2], [3, 50]]],
    [5, 3, [[1, 24], [2, 6], [3, 150]]],
    [1, 2, [[1, 2]]],
  ]) {
    const { components } = await reads.bom(id, quantity);
    const result = new Map(components.map((line) => [line.material.id, line.quantity]));
    assert.deepEqual(result, new Map(expected));
    assert.deepEqual(result, explodeKit(id, quantity, tree));
  }
});

test('etki sorgusu adım sayısını, doğrudan ve dolaylı açık iş emri ihtiyacını döndürür', async () => {
  await load([
    ...kitRows, workOrder(12, 'OPEN', 5, 1), workOrder(15, 'OPEN', 1, 3),
    workOrder(9, 'COMPLETED', 4, 1),
  ]);

  const impact = await new InventoryQueries(driver).impact(1);
  assert.deepEqual(impact.kits.map(({ code, steps }) => [code, steps]), [['KIT-KNK', 1], ['KIT-FBR', 2]]);
  assert.deepEqual(impact.workOrders.map(({ code, quantity, via }) =>
    [code, quantity, via.map((line) => [line.material.code, line.direct])]),
  [['IE-12', 8, [['KIT-FBR', false]]], ['IE-15', 3, [['KNK-01', true]]]]);
  assert.equal(impact.totalQuantity, 11);
});

test('malzeme kaynakları araç stoğu, yeterli muadil ve en hızlı yönlü rotaya göre bulunur', async () => {
  const link = (fromId, toId, hours) =>
    record('warehouseLinksChanged', 'link:' + fromId + ':' + toId, { fromId, toId, hours });
  await load([
    ...kitRows, material(6, 'EK-02'),
    warehouse(1, 'MERKEZ', 'CENTRAL'), warehouse(2, 'BOLGE-K', 'REGIONAL'),
    warehouse(3, 'BOLGE-B', 'REGIONAL'), warehouse(4, 'ARAC-1', 'VEHICLE', { teamId: 1, active: true }),
    record('warehouseChanged', 'team:1', { id: 1, name: 'Saha Ekibi 1' }),
    link(1, 2, 4), link(1, 3, 4), link(3, 2, 2), link(2, 4, 1), link(1, 4, 6),
    record('materialSubstitutesChanged', 'substitute:2:6', { fromId: 2, toId: 6 }),
    balance(1, 2, 1, 50), balance(3, 2, 1, 10), balance(2, 6, 1, 5),
    workOrder(20, 'ASSIGNED', 2, 2, 1),
  ]);
  const reads = new InventoryQueries(driver);
  const sources = async (missing) => {
    const { shortages } = await reads.materialSources(20);
    assert.equal(shortages.length, 1);
    assert.equal(shortages[0].missing, missing);
    return shortages[0].sources.map(({ warehouse, material, substitute, hours, route }) =>
      [warehouse.code, material.code, substitute, hours, route]);
  };
  const regional = ['BOLGE-K', 'EK-02', true, 1, ['BOLGE-K', 'ARAC-1']];
  const exact = [
    ['BOLGE-B', 'EK-01', false, 3, ['BOLGE-B', 'BOLGE-K', 'ARAC-1']],
    ['MERKEZ', 'EK-01', false, 5, ['MERKEZ', 'BOLGE-K', 'ARAC-1']],
  ];
  assert.deepEqual(await sources(2), [regional, ...exact]);
  await apply(balance(2, 6, 2, 1), 1);
  assert.deepEqual(await sources(2), exact);
  await apply(balance(4, 2, 1, 1), 2);
  assert.deepEqual(await sources(1), [regional, ...exact]);
  await apply(balance(4, 2, 2, 2), 3);
  assert.deepEqual((await reads.materialSources(20)).shortages, []);
});
