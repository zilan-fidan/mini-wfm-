import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProjectAssignedWorkOrderMaterials1797400000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE VIEW workforce.inventory_graph_orders_with_team AS
      SELECT orders.*, wo.team_id AS "teamId"
      FROM workforce.inventory_graph_orders orders JOIN workforce.work_order wo ON wo.id = orders.id;

      ALTER VIEW workforce.inventory_graph_snapshot RENAME TO inventory_graph_snapshot_before_sources;
      CREATE VIEW workforce.inventory_graph_snapshot AS
        SELECT kind, entity_key, payload FROM workforce.inventory_graph_snapshot_before_sources
        WHERE kind <> 'workOrderMaterialsChanged'
        UNION ALL
        SELECT 'workOrderMaterialsChanged', 'workOrder:' || id, to_jsonb(orders)
        FROM workforce.inventory_graph_orders_with_team orders WHERE status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS');

      CREATE FUNCTION workforce.capture_graph_order_source() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        order_id integer;
        event_data jsonb;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          order_id := OLD.id;
          event_data := jsonb_build_object('id', order_id, 'deleted', true);
        ELSE
          order_id := NEW.id;
          IF NEW.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS') THEN
            SELECT to_jsonb(orders) INTO event_data FROM workforce.inventory_graph_orders_with_team orders WHERE orders.id = order_id;
          ELSE
            event_data := jsonb_build_object('id', order_id, 'status', NEW.status, 'deleted', true);
          END IF;
        END IF;
        INSERT INTO workforce.inventory_graph_outbox (kind, entity_key, payload)
        VALUES ('workOrderMaterialsChanged', 'workOrder:' || order_id, event_data);
        RETURN NULL;
      END;
      $$;

      DROP TRIGGER graph_work_order ON workforce.work_order;
      CREATE TRIGGER graph_work_order AFTER INSERT OR UPDATE OF status, code, team_id OR DELETE ON workforce.work_order
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_graph_order_source();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER graph_work_order ON workforce.work_order;
      DROP FUNCTION workforce.capture_graph_order_source();
      CREATE TRIGGER graph_work_order AFTER INSERT OR UPDATE OF status, code OR DELETE ON workforce.work_order
        FOR EACH ROW EXECUTE FUNCTION workforce.capture_inventory_graph();
      DROP VIEW workforce.inventory_graph_snapshot;
      DROP VIEW workforce.inventory_graph_orders_with_team;
      ALTER VIEW workforce.inventory_graph_snapshot_before_sources RENAME TO inventory_graph_snapshot;
    `);
  }
}
