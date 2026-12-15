import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInventoryGraphOutbox1797200000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.inventory_graph_outbox (
        id bigserial PRIMARY KEY,
        kind text NOT NULL,
        entity_key text NOT NULL,
        transaction_id text NOT NULL DEFAULT pg_current_xact_id()::text,
        payload jsonb NOT NULL
      );

      CREATE VIEW workforce.inventory_graph_orders AS
      SELECT wo.id, wo.code, wo.status,
        COALESCE(jsonb_agg(jsonb_build_object('materialId', plan.material_id, 'quantity', plan.quantity)
          ORDER BY plan.material_id) FILTER (WHERE plan.material_id IS NOT NULL), '[]'::jsonb) AS materials
      FROM workforce.work_order wo LEFT JOIN workforce.work_order_material plan ON plan.work_order_id = wo.id
      GROUP BY wo.id;

      CREATE VIEW workforce.inventory_graph_snapshot AS
        SELECT 'warehouseChanged'::text kind, 'warehouse:' || id AS entity_key,
          jsonb_build_object('id', id, 'code', code, 'type', type, 'teamId', team_id, 'active', active) AS payload
        FROM workforce.warehouse
      UNION ALL SELECT 'warehouseChanged', 'team:' || id, jsonb_build_object('id', id, 'name', name) FROM workforce.team
      UNION ALL SELECT 'materialChanged', 'material:' || id,
        jsonb_build_object('id', id, 'code', code, 'unit', unit, 'isKit', is_kit) FROM workforce.material
      UNION ALL SELECT 'warehouseLinksChanged', 'link:' || from_warehouse_id || ':' || to_warehouse_id,
        jsonb_build_object('fromId', from_warehouse_id, 'toId', to_warehouse_id, 'hours', transfer_hours) FROM workforce.warehouse_link
      UNION ALL SELECT 'materialComponentsChanged', 'component:' || kit_id || ':' || component_id,
        jsonb_build_object('fromId', kit_id, 'toId', component_id, 'qty', quantity) FROM workforce.material_component
      UNION ALL SELECT 'materialSubstitutesChanged', 'substitute:' || material_id || ':' || substitute_id,
        jsonb_build_object('fromId', material_id, 'toId', substitute_id) FROM workforce.material_substitute
      UNION ALL SELECT 'stockChanged', 'stock:' || warehouse_id || ':' || material_id,
        jsonb_build_object('warehouseId', warehouse_id, 'materialId', material_id, 'quantity', quantity, 'version', version) FROM workforce.stock
      UNION ALL SELECT 'workOrderMaterialsChanged', 'workOrder:' || id, to_jsonb(orders)
        FROM workforce.inventory_graph_orders orders WHERE status = 'OPEN';

      CREATE FUNCTION workforce.capture_inventory_graph() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        row_data jsonb;
        projection_key text;
        projection_kind text;
        event_data jsonb;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          row_data := to_jsonb(OLD);
        ELSE
          row_data := to_jsonb(NEW);
        END IF;

        CASE TG_TABLE_NAME
          WHEN 'warehouse' THEN
            projection_kind := 'warehouseChanged';
            projection_key := 'warehouse:' || (row_data->>'id');
            event_data := jsonb_build_object('id', row_data->'id');
          WHEN 'team' THEN
            projection_kind := 'warehouseChanged';
            projection_key := 'team:' || (row_data->>'id');
            event_data := jsonb_build_object('id', row_data->'id');
          WHEN 'material' THEN
            projection_kind := 'materialChanged';
            projection_key := 'material:' || (row_data->>'id');
            event_data := jsonb_build_object('id', row_data->'id');
          WHEN 'warehouse_link' THEN
            projection_kind := 'warehouseLinksChanged';
            projection_key := 'link:' || (row_data->>'from_warehouse_id') || ':' || (row_data->>'to_warehouse_id');
            event_data := jsonb_build_object('fromId', row_data->'from_warehouse_id', 'toId', row_data->'to_warehouse_id');
          WHEN 'material_component' THEN
            projection_kind := 'materialComponentsChanged';
            projection_key := 'component:' || (row_data->>'kit_id') || ':' || (row_data->>'component_id');
            event_data := jsonb_build_object('fromId', row_data->'kit_id', 'toId', row_data->'component_id');
          WHEN 'material_substitute' THEN
            projection_kind := 'materialSubstitutesChanged';
            projection_key := 'substitute:' || (row_data->>'material_id') || ':' || (row_data->>'substitute_id');
            event_data := jsonb_build_object('fromId', row_data->'material_id', 'toId', row_data->'substitute_id');
          WHEN 'stock' THEN
            projection_kind := 'stockChanged';
            projection_key := 'stock:' || (row_data->>'warehouse_id') || ':' || (row_data->>'material_id');
            event_data := jsonb_build_object('warehouseId', row_data->'warehouse_id', 'materialId', row_data->'material_id',
              'quantity', 0, 'version', (row_data->>'version')::integer + 1);
          WHEN 'work_order' THEN
            projection_kind := 'workOrderMaterialsChanged';
            projection_key := 'workOrder:' || (row_data->>'id');
            event_data := jsonb_build_object('id', row_data->'id', 'code', row_data->'code', 'status', row_data->'status');
          WHEN 'work_order_outbox' THEN
            IF row_data->'payload'->>'eventType' IS DISTINCT FROM 'workOrderMaterialsChanged'
              OR row_data->'payload'->>'reason' IS DISTINCT FROM 'PLAN_UPDATED' THEN RETURN NULL;
            END IF;
            projection_kind := 'workOrderMaterialsChanged';
            projection_key := 'workOrder:' || (row_data->'payload'->'workOrder'->>'id');
        END CASE;

        IF TG_OP = 'DELETE' THEN
          event_data := event_data || '{"deleted":true}'::jsonb;
        ELSIF TG_TABLE_NAME = 'work_order' AND row_data->>'status' <> 'OPEN' THEN
          event_data := event_data || '{"deleted":true}'::jsonb;
        ELSIF TG_TABLE_NAME = 'work_order' THEN
          SELECT to_jsonb(orders) INTO event_data FROM workforce.inventory_graph_orders orders
          WHERE orders.id = (row_data->>'id')::integer;
        ELSIF TG_TABLE_NAME = 'work_order_outbox' THEN
          SELECT to_jsonb(orders) INTO event_data FROM workforce.inventory_graph_orders orders
          WHERE orders.id = (row_data->'payload'->'workOrder'->>'id')::integer;
        ELSE
          SELECT payload INTO event_data FROM workforce.inventory_graph_snapshot WHERE entity_key = projection_key;
        END IF;

        IF event_data IS NOT NULL THEN
          INSERT INTO workforce.inventory_graph_outbox (kind, entity_key, payload)
          VALUES (projection_kind, projection_key, event_data);
        END IF;
        RETURN NULL;
      END;
      $$;

      CREATE TRIGGER graph_warehouse AFTER INSERT OR UPDATE OR DELETE ON workforce.warehouse
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_team AFTER INSERT OR UPDATE OF name OR DELETE ON workforce.team
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_material AFTER INSERT OR UPDATE OR DELETE ON workforce.material
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_links AFTER INSERT OR UPDATE OR DELETE ON workforce.warehouse_link
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_components AFTER INSERT OR UPDATE OR DELETE ON workforce.material_component
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_substitutes AFTER INSERT OR UPDATE OR DELETE ON workforce.material_substitute
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_stock AFTER INSERT OR UPDATE OR DELETE ON workforce.stock
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_work_order AFTER INSERT OR UPDATE OF status, code OR DELETE ON workforce.work_order
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      CREATE TRIGGER graph_material_plan AFTER INSERT ON workforce.work_order_outbox
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER graph_material_plan ON workforce.work_order_outbox;
      DROP TRIGGER graph_work_order ON workforce.work_order;
      DROP TRIGGER graph_stock ON workforce.stock;
      DROP TRIGGER graph_substitutes ON workforce.material_substitute;
      DROP TRIGGER graph_components ON workforce.material_component;
      DROP TRIGGER graph_links ON workforce.warehouse_link;
      DROP TRIGGER graph_material ON workforce.material;
      DROP TRIGGER graph_team ON workforce.team;
      DROP TRIGGER graph_warehouse ON workforce.warehouse;
      DROP FUNCTION workforce.capture_inventory_graph();
      DROP VIEW workforce.inventory_graph_snapshot, workforce.inventory_graph_orders;
      DROP TABLE workforce.inventory_graph_outbox;
    `);
  }
}
