import neo4j, { type Driver, type ManagedTransaction } from 'neo4j-driver';
import { snapshotContains, type GraphEvent, type GraphRecord, type GraphSnapshot } from './graph-event';

const graphLabels = ['Warehouse', 'Material', 'Team', 'WorkOrder'] as const;
type Label = typeof graphLabels[number];
const edgeTypes = {
  warehouseLinksChanged: { from: 'Warehouse', to: 'Warehouse', type: 'SHIPS_TO', listKey: 'links', property: 'hours' },
  materialComponentsChanged: { from: 'Material', to: 'Material', type: 'CONTAINS', listKey: 'components', property: 'qty' },
  materialSubstitutesChanged: { from: 'Material', to: 'Material', type: 'CAN_BE_REPLACED_BY', listKey: 'substitutes' },
} as const;

const activeOrderStatuses = new Set(['OPEN', 'ASSIGNED', 'IN_PROGRESS']);

const labelKeys = { Warehouse: 'warehouse', Material: 'material', Team: 'team', WorkOrder: 'workOrder' } as const;
const constraints = [
  ['Warehouse', 'id'], ['Material', 'id'], ['Team', 'id'], ['WorkOrder', 'id'],
  ['GraphProjection', 'id'], ['GraphRevision', 'key'],
] as const;

export class GraphProjection {
  constructor(private readonly driver: Driver) {}

  async connect() {
    await this.driver.verifyConnectivity();
    const session = this.driver.session();
    try {
      for (const [label, property] of constraints) {
        await session.run(`CREATE CONSTRAINT graph_${label.toLowerCase()}_unique IF NOT EXISTS
          FOR (n:${label}) REQUIRE n.${property} IS UNIQUE`);
      }
    } finally {
      await session.close();
    }
  }

  async apply(event: GraphEvent) {
    await this.write(async (tx) => {
      const snapshot = await this.lock(tx);
      if (snapshot && snapshotContains(snapshot, event.transactionId)) return;
      await this.applyRecord(tx, event, event.revision);
    });
  }

  async rebuild(load: () => Promise<GraphSnapshot>): Promise<number> {
    return this.write(async (tx) => {
      await this.lock(tx);
      const snapshot = await load();
      await tx.run('MATCH (n) WHERE NOT (n:GraphProjection) DETACH DELETE n');
      for (const record of snapshot.records) await this.applyRecord(tx, record, '0');
      await tx.run("MATCH (p:GraphProjection {id: 'inventory'}) SET p.snapshot = $snapshot", { snapshot: snapshot.snapshot });
      return snapshot.records.length;
    });
  }

  async counts() {
    const session = this.driver.session();
    try {
      const result = await session.run(`
        CALL { MATCH (n) WHERE n:Warehouse OR n:Material OR n:Team OR n:WorkOrder RETURN count(n) AS nodes }
        CALL { MATCH ()-[r]->() RETURN count(r) AS relationships }
        RETURN nodes, relationships
      `);
      return result.records[0].toObject();
    } finally {
      await session.close();
    }
  }

  private async write<T>(operation: (tx: ManagedTransaction) => Promise<T>): Promise<T> {
    const session = this.driver.session();
    try {
      return await session.executeWrite(operation);
    } finally {
      await session.close();
    }
  }

  private async lock(tx: ManagedTransaction): Promise<string | null> {
    const result = await tx.run(`
      MERGE (p:GraphProjection {id: 'inventory'})
      SET p.lockedAt = timestamp()
      RETURN p.snapshot AS snapshot
    `);
    return result.records[0].get('snapshot');
  }

  private async applyRecord(tx: ManagedTransaction, record: GraphRecord, revision: string) {
    const { kind, key, data } = record;
    const state = (await tx.run('MATCH (r:GraphRevision {key: $key}) RETURN r.revision AS revision, r.stockVersion AS version', { key })).records[0];
    if (kind === 'stockChanged') {
      if (state && Number(data.version) <= (state.get('version') ?? 0)) return;
    } else if (state && BigInt(revision) <= BigInt(state.get('revision'))) {
      return;
    }

    const deleted = data.deleted === true ||
      (kind === 'workOrderMaterialsChanged' && !activeOrderStatuses.has(String(data.status)));
    if (kind === 'warehouseChanged') {
      if (key.startsWith('team:')) {
        await this.node(tx, 'Team', Number(data.id), { name: data.name ?? null }, deleted);
      } else {
        await this.node(tx, 'Warehouse', Number(data.id), { code: data.code ?? null, type: data.type ?? null }, deleted);
        if (!deleted) {
          const warehouseId = neo4j.int(Number(data.id));
          await tx.run('MATCH (:Team)-[r:USES]->(:Warehouse {id: $warehouseId}) DELETE r', { warehouseId });
          if (data.type === 'VEHICLE' && data.teamId != null && data.active !== false) {
            await this.edge(tx, 'Team', 'Warehouse', 'USES', Number(data.teamId), Number(data.id), {}, false);
          }
        }
      }
    } else if (kind === 'materialChanged') {
      await this.node(tx, 'Material', Number(data.id), { code: data.code ?? null, unit: data.unit ?? null, isKit: data.isKit ?? null }, deleted);
    } else if (kind === 'stockChanged') {
      await this.edge(tx, 'Warehouse', 'Material', 'HOLDS', Number(data.warehouseId), Number(data.materialId),
        { qty: data.quantity, version: neo4j.int(Number(data.version)) }, deleted || Number(data.quantity) === 0);
    } else if (kind === 'workOrderMaterialsChanged') {
      const id = Number(data.id);
      await this.node(tx, 'WorkOrder', id, { code: data.code ?? null, status: data.status ?? null }, deleted);
      if (!deleted) {
        await tx.run('MATCH (:WorkOrder {id: $id})-[r:NEEDS|ASSIGNED_TO]->() DELETE r', { id: neo4j.int(id) });
        if (data.teamId != null) await this.edge(tx, 'WorkOrder', 'Team', 'ASSIGNED_TO', id, Number(data.teamId), {}, false, true);
        for (const line of (data.materials ?? []) as { materialId: number; quantity: number }[]) {
          await this.edge(tx, 'WorkOrder', 'Material', 'NEEDS', Number(data.id), line.materialId, { qty: line.quantity }, false, true);
        }
      }
    } else {
      const definition = edgeTypes[kind];
      const fromId = Number(data.fromId);
      if (Array.isArray(data.targets)) {
        await tx.run(`MATCH (:${definition.from} {id: $fromId})-[r:${definition.type}]->() DELETE r`,
          { fromId: neo4j.int(fromId) });
        for (const target of data.targets as { toId: number; hours?: number; qty?: number }[]) {
          const props = 'property' in definition ? { [definition.property]: target[definition.property] } : {};
          await this.edge(tx, definition.from, definition.to, definition.type, fromId, target.toId, props, false);
        }
      } else {
        // Geçişten önce kuyruğa yazılmış tekil bağlantı olayları yeni listeyi ezemez.
        const [listState] = (await tx.run('MATCH (r:GraphRevision {key: $key}) RETURN r.revision AS revision',
          { key: `${definition.listKey}:${fromId}` })).records;
        if (listState && BigInt(revision) <= BigInt(listState.get('revision'))) return;
        const props = 'property' in definition ? { [definition.property]: data[definition.property] ?? null } : {};
        await this.edge(tx, definition.from, definition.to, definition.type, fromId, Number(data.toId), props, deleted);
      }
    }

    await tx.run(`
      MERGE (r:GraphRevision {key: $key})
      SET r.revision = $revision, r.stockVersion = $version, r.deleted = $deleted
    `, { key, revision, version: kind === 'stockChanged' ? Number(data.version) : null,
      deleted });
  }

  private async node(tx: ManagedTransaction, label: Label, id: number, props: object, deleted: boolean) {
    const params = { id: neo4j.int(id), props };
    if (deleted) await tx.run(`MATCH (n:${label} {id: $id}) DETACH DELETE n`, params);
    else await tx.run(`MERGE (n:${label} {id: $id}) SET n += $props`, params);
  }

  private async edge(
    tx: ManagedTransaction, from: Label, to: Label, type: string,
    fromId: number, toId: number, props: object, deleted: boolean, ignoreSourceTombstone = false,
  ) {
    const params = { fromId: neo4j.int(fromId), toId: neo4j.int(toId), props,
      fromKey: `${labelKeys[from]}:${fromId}`, toKey: `${labelKeys[to]}:${toId}`, ignoreSourceTombstone };
    if (deleted) {
      await tx.run(`MATCH (a:${from} {id: $fromId})-[r:${type}]->(b:${to} {id: $toId}) DELETE r`, params);
    } else {
      await tx.run(`
        OPTIONAL MATCH (src:GraphRevision {key: $fromKey})
        OPTIONAL MATCH (dst:GraphRevision {key: $toKey})
        WITH src, dst WHERE ($ignoreSourceTombstone OR NOT coalesce(src.deleted, false)) AND NOT coalesce(dst.deleted, false)
        MERGE (a:${from} {id: $fromId}) MERGE (b:${to} {id: $toId})
        MERGE (a)-[r:${type}]->(b) SET r = $props
      `, params);
    }
  }
}
