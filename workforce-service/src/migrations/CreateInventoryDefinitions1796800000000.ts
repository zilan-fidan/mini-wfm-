import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInventoryDefinitions1796800000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE workforce.warehouse_type AS ENUM ('CENTRAL', 'REGIONAL', 'VEHICLE');
      CREATE TYPE workforce.material_unit AS ENUM ('PIECE', 'METER', 'KG');
      CREATE TABLE workforce.warehouse (
        id serial PRIMARY KEY,
        code varchar(50) NOT NULL CONSTRAINT uq_warehouse_code UNIQUE,
        name varchar(200) NOT NULL,
        type workforce.warehouse_type NOT NULL,
        location geography(Point, 4326),
        team_id integer REFERENCES workforce.team(id),
        active boolean NOT NULL DEFAULT true,
        CHECK ((type = 'VEHICLE' AND team_id IS NOT NULL) OR (type <> 'VEHICLE' AND location IS NOT NULL))
      );
      CREATE UNIQUE INDEX uq_warehouse_vehicle_team ON workforce.warehouse(team_id) WHERE type = 'VEHICLE';
      CREATE TABLE workforce.warehouse_link (
        from_warehouse_id integer REFERENCES workforce.warehouse(id) ON DELETE CASCADE,
        to_warehouse_id integer REFERENCES workforce.warehouse(id) ON DELETE CASCADE,
        transfer_hours numeric NOT NULL CHECK (transfer_hours BETWEEN 0.5 AND 72),
        PRIMARY KEY (from_warehouse_id, to_warehouse_id),
        CHECK (from_warehouse_id <> to_warehouse_id)
      );
      CREATE INDEX idx_warehouse_link_target ON workforce.warehouse_link(to_warehouse_id);
      CREATE TABLE workforce.material (
        id serial PRIMARY KEY,
        code varchar(50) NOT NULL CONSTRAINT uq_material_code UNIQUE,
        name varchar(200) NOT NULL,
        unit workforce.material_unit NOT NULL,
        is_kit boolean NOT NULL DEFAULT false,
        active boolean NOT NULL DEFAULT true
      );
      CREATE TABLE workforce.material_component (
        kit_id integer REFERENCES workforce.material(id) ON DELETE CASCADE,
        component_id integer REFERENCES workforce.material(id) ON DELETE RESTRICT,
        quantity numeric NOT NULL CHECK (quantity > 0 AND quantity < 'Infinity'::numeric),
        PRIMARY KEY (kit_id, component_id),
        CHECK (kit_id <> component_id)
      );
      CREATE INDEX idx_material_component_component ON workforce.material_component(component_id);
      CREATE TABLE workforce.material_substitute (
        material_id integer REFERENCES workforce.material(id) ON DELETE CASCADE,
        substitute_id integer REFERENCES workforce.material(id) ON DELETE CASCADE,
        PRIMARY KEY (material_id, substitute_id),
        CHECK (material_id <> substitute_id)
      );
      CREATE INDEX idx_material_substitute_target ON workforce.material_substitute(substitute_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE workforce.material_substitute, workforce.material_component, workforce.material,
        workforce.warehouse_link, workforce.warehouse;
      DROP TYPE workforce.material_unit, workforce.warehouse_type;
    `);
  }
}
