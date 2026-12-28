import type { MigrationInterface, QueryRunner } from 'typeorm';

const relations = [
  { table: 'warehouse_link', parent: 'warehouse', source: 'from_warehouse_id', target: 'to_warehouse_id',
    key: 'links', kind: 'warehouseLinksChanged', property: 'hours', column: 'transfer_hours' },
  { table: 'material_component', parent: 'material', source: 'kit_id', target: 'component_id',
    key: 'components', kind: 'materialComponentsChanged', property: 'qty', column: 'quantity' },
  { table: 'material_substitute', parent: 'material', source: 'material_id', target: 'substitute_id',
    key: 'substitutes', kind: 'materialSubstitutesChanged' },
] as const;

const listPredicate = "entity_key ~ '^(links|components|substitutes):'";

function relationView(asLists: boolean) {
  return relations.map((relation) => {
    const { table, parent, source, target, key, kind } = relation;
    const extra = 'property' in relation ? `, '${relation.property}', edge.${relation.column}` : '';
    if (!asLists) {
      const oldPrefix = { links: 'link', components: 'component', substitutes: 'substitute' }[key];
      return `SELECT '${kind}', '${oldPrefix}:' || edge.${source} || ':' || edge.${target},
        jsonb_build_object('fromId', edge.${source}, 'toId', edge.${target}${extra}) FROM workforce.${table} edge`;
    }
    return `SELECT '${kind}', '${key}:' || owner.id,
      jsonb_build_object('fromId', owner.id, 'targets', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('toId', edge.${target}${extra}) ORDER BY edge.${target})
        FROM workforce.${table} edge WHERE edge.${source} = owner.id
      ), '[]'::jsonb)) FROM workforce.${parent} owner`;
  }).join('\nUNION ALL ');
}

function snapshotView(asLists: boolean) {
  return `
    CREATE OR REPLACE VIEW workforce.inventory_graph_snapshot AS
      SELECT 'warehouseChanged'::text kind, 'warehouse:' || id AS entity_key,
        jsonb_build_object('id', id, 'code', code, 'type', type, 'teamId', team_id, 'active', active) AS payload
      FROM workforce.warehouse
    UNION ALL SELECT 'warehouseChanged', 'team:' || id, jsonb_build_object('id', id, 'name', name) FROM workforce.team
    UNION ALL SELECT 'materialChanged', 'material:' || id,
      jsonb_build_object('id', id, 'code', code, 'unit', unit, 'isKit', is_kit) FROM workforce.material
    UNION ALL ${relationView(asLists)}
    UNION ALL SELECT 'stockChanged', 'stock:' || warehouse_id || ':' || material_id,
      jsonb_build_object('warehouseId', warehouse_id, 'materialId', material_id, 'quantity', quantity, 'version', version) FROM workforce.stock
    UNION ALL SELECT 'workOrderMaterialsChanged', 'workOrder:' || id, to_jsonb(orders)
      FROM workforce.inventory_graph_orders orders WHERE status = 'OPEN';
  `;
}

export class ProjectInventoryRelationLists1797300000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ${snapshotView(true)}
      CREATE UNIQUE INDEX uq_graph_relation_list_transaction
        ON workforce.inventory_graph_outbox(transaction_id, entity_key) WHERE ${listPredicate};
      CREATE FUNCTION workforce.capture_graph_relation_list() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        owner_id integer;
        projection_key text;
        event_data jsonb;
      BEGIN
        owner_id := ((CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END)->>TG_ARGV[0])::integer;
        IF TG_WHEN = 'BEFORE' THEN
          IF TG_ARGV[1] = 'links' THEN
            PERFORM 1 FROM workforce.warehouse WHERE id = owner_id FOR NO KEY UPDATE;
          ELSE
            PERFORM 1 FROM workforce.material WHERE id = owner_id FOR NO KEY UPDATE;
          END IF;
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          RETURN NEW;
        END IF;

        projection_key := TG_ARGV[1] || ':' || owner_id;
        SELECT payload INTO event_data FROM workforce.inventory_graph_snapshot WHERE entity_key = projection_key;
        IF event_data IS NOT NULL THEN
          INSERT INTO workforce.inventory_graph_outbox (kind, entity_key, payload)
          VALUES (TG_ARGV[2], projection_key, event_data)
          ON CONFLICT (transaction_id, entity_key) WHERE ${listPredicate}
          DO UPDATE SET payload = EXCLUDED.payload;
        END IF;
        RETURN NULL;
      END;
      $$;

      ${relations.map(({ table, source, key, kind }) => `
        DROP TRIGGER graph_${key} ON workforce.${table};
        CREATE TRIGGER graph_${key}_lock BEFORE INSERT OR UPDATE OR DELETE ON workforce.${table}
          FOR EACH ROW EXECUTE FUNCTION workforce.capture_graph_relation_list('${source}', '${key}', '${kind}');
        CREATE TRIGGER graph_${key} AFTER INSERT OR UPDATE OR DELETE ON workforce.${table}
          FOR EACH ROW EXECUTE FUNCTION workforce.capture_graph_relation_list('${source}', '${key}', '${kind}');
      `).join('\n')}
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ${relations.map(({ table, key }) => `
        DROP TRIGGER graph_${key}_lock ON workforce.${table};
        DROP TRIGGER graph_${key} ON workforce.${table};
        CREATE TRIGGER graph_${key} AFTER INSERT OR UPDATE OR DELETE ON workforce.${table}
          FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      `).join('\n')}
      DROP FUNCTION workforce.capture_graph_relation_list();
      DROP INDEX workforce.uq_graph_relation_list_transaction;
      ${snapshotView(false)}
    `);
  }
}
