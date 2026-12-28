import { RpcException } from '@nestjs/microservices';
import neo4j, { type Driver, type ManagedTransaction } from 'neo4j-driver';
import { subtractQuantity, sumPaths } from './path-quantity';

type Material = { id: number; code: string; unit: string; isKit: boolean };
type Paths = { material: Material; paths: number[][] };
type Source = {
  warehouse: { id: number; code: string; type: string };
  material: Material; substitute: boolean; available: number; hours: number; route: string[];
};

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

function checked<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof RangeError) fail(400, error.message);
    throw error;
  }
}

const bomQuery = `
  MATCH (root:Material {id: $id}) WHERE root.code IS NOT NULL
  OPTIONAL MATCH path = (root)-[:CONTAINS*0..]->(leaf:Material)
  WHERE leaf.isKit = false
  WITH root, leaf, collect([$quantity] + [edge IN relationships(path) | edge.qty]) AS paths
  ORDER BY leaf.code, leaf.id
  RETURN root{.id, .code, .unit, .isKit} AS root,
    collect(CASE WHEN leaf IS NULL THEN null ELSE {material: leaf{.id, .code, .unit, .isKit}, paths: paths} END) AS lines
`;

const impactQuery = `
  MATCH (item:Material {id: $id}) WHERE item.code IS NOT NULL
  CALL {
    WITH item
    MATCH path = (kit:Material)-[:CONTAINS*1..]->(item)
    WHERE kit.isKit = true
    WITH kit, min(length(path)) AS steps
    ORDER BY steps, kit.code, kit.id
    RETURN collect(kit{.id, .code, steps: steps}) AS kits
  }
  CALL {
    WITH item
    MATCH (wo:WorkOrder)-[need:NEEDS]->(root:Material)
    WHERE wo.status = 'OPEN'
    MATCH path = (root)-[:CONTAINS*0..]->(item)
    WITH wo, root, item, collect([need.qty] + [edge IN relationships(path) | edge.qty]) AS paths
    ORDER BY root.code, root.id
    WITH wo, collect({material: root{.id, .code, .unit, .isKit}, direct: root = item, paths: paths}) AS via
    ORDER BY wo.code, wo.id
    RETURN collect({workOrder: wo{.id, .code}, via: via}) AS workOrders
  }
  RETURN item{.id, .code, .unit, .isKit} AS material, kits, workOrders
`;

const workOrderNeedsQuery = `
  MATCH (wo:WorkOrder {id: $id})
  OPTIONAL MATCH (wo)-[:ASSIGNED_TO]->(:Team)-[:USES]->(vehicle:Warehouse)
  OPTIONAL MATCH (wo)-[need:NEEDS]->(root:Material)
  OPTIONAL MATCH path = (root)-[:CONTAINS*0..]->(leaf:Material) WHERE leaf.isKit = false
  WITH wo, vehicle, leaf, collect([need.qty] + [edge IN relationships(path) | edge.qty]) AS paths
  OPTIONAL MATCH (vehicle)-[held:HOLDS]->(leaf)
  WITH wo, vehicle, leaf, paths, coalesce(held.qty, 0) AS available
  ORDER BY leaf.code, leaf.id
  RETURN wo{.id, .code, .status} AS workOrder, vehicle{.id, .code} AS vehicle,
    collect(CASE WHEN leaf IS NULL THEN null ELSE {
      material: leaf{.id, .code, .unit, .isKit}, paths: paths, available: available
    } END) AS needs
`;

const sourceRoutesQuery = `
  MATCH (vehicle:Warehouse {id: $vehicleId})
  MATCH (item:Material {id: $materialId})
  OPTIONAL MATCH (item)-[:CAN_BE_REPLACED_BY]->(alternative:Material)
  WITH vehicle, item, [item] + collect(DISTINCT alternative) AS candidates
  UNWIND candidates AS candidate
  MATCH (depot:Warehouse)-[held:HOLDS]->(candidate)
  WHERE depot <> vehicle AND held.qty >= $missing
  MATCH path = (depot)-[:SHIPS_TO*1..4]->(vehicle)
  WITH depot, candidate, held, item, path,
    reduce(hours = 0.0, leg IN relationships(path) | hours + leg.hours) AS hours
  ORDER BY hours, length(path), [point IN nodes(path) | point.code]
  WITH depot, candidate, held, item, head(collect({hours: hours, route: [point IN nodes(path) | point.code]})) AS best
  ORDER BY best.hours, candidate <> item, depot.code, candidate.code, depot.id, candidate.id
  RETURN depot{.id, .code, .type} AS warehouse, candidate{.id, .code, .unit, .isKit} AS material,
    candidate <> item AS substitute, held.qty AS available, best.hours AS hours, best.route AS route
`;

export class InventoryQueries {
  constructor(private readonly driver: Driver) {}

  async bom(id: number, quantity: number) {
    return this.read(async (tx) => {
      const [row] = (await tx.run(bomQuery, { id: neo4j.int(id), quantity })).records;
      if (!row) fail(404, 'Malzeme graf üzerinde bulunamadı');
      return checked(() => ({
        material: row.get('root') as Material,
        quantity,
        components: (row.get('lines') as Paths[]).map(({ material, paths }) => ({ material, quantity: sumPaths(paths) })),
      }));
    });
  }

  async impact(id: number) {
    return this.read(async (tx) => {
      const [row] = (await tx.run(impactQuery, { id: neo4j.int(id) })).records;
      if (!row) fail(404, 'Malzeme graf üzerinde bulunamadı');
      return checked(() => {
        const orders: { workOrder: { id: number; code: string }; via: (Paths & { direct: boolean })[] }[] = row.get('workOrders');
        const workOrders = orders.map(({ workOrder, via }) => ({
          ...workOrder,
          quantity: sumPaths(via.flatMap(({ paths }) => paths)),
          via: via.map(({ material, direct, paths }) => ({ material, direct, quantity: sumPaths(paths) })),
        }));
        return {
          material: row.get('material') as Material, kits: row.get('kits'),
          workOrders, totalQuantity: sumPaths(orders.flatMap(({ via }) => via.flatMap(({ paths }) => paths))),
        };
      });
    });
  }

  async materialSources(id: number) {
    return this.read(async (tx) => {
      const [row] = (await tx.run(workOrderNeedsQuery, { id: neo4j.int(id) })).records;
      if (!row) fail(404, 'İş emri graf üzerinde bulunamadı');
      const workOrder: { id: number; code: string; status: string } = row.get('workOrder');
      if (workOrder.status !== 'ASSIGNED' && workOrder.status !== 'IN_PROGRESS') {
        fail(409, 'Malzeme kaynağı yalnızca atanmış veya devam eden iş emirleri için hesaplanabilir');
      }
      const vehicle: { id: number; code: string } | null = row.get('vehicle');
      if (!vehicle) fail(409, 'İş emrinin ekibine bağlı aktif araç deposu yok');
      const needs: (Paths & { available: number })[] = row.get('needs');
      const shortages = [];
      for (const { material, paths, available } of needs) {
        const required = checked(() => sumPaths(paths));
        if (available >= required) continue;
        const missing = checked(() => subtractQuantity(required, available));
        const sources = await tx.run(sourceRoutesQuery, { vehicleId: neo4j.int(vehicle.id), materialId: neo4j.int(material.id), missing });
        shortages.push({ material, required, available, missing, sources: sources.records.map((source) => source.toObject() as Source) });
      }
      return { workOrder, vehicle, shortages };
    });
  }

  private async read<T>(query: (tx: ManagedTransaction) => Promise<T>) {
    const session = this.driver.session();
    try {
      return await session.executeRead(query);
    } finally {
      await session.close();
    }
  }
}
