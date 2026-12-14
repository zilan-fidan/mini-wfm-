import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStockMovements1797000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM workforce.stock_balance balance
          JOIN workforce.material material ON material.id = balance.material_id WHERE material.is_kit
        ) THEN
          RAISE EXCEPTION 'Kit bakiyesi içeren eski stok kayıtları bileşenlerine ayrılmalıdır';
        END IF;
      END;
      $$;
      ALTER TABLE workforce.stock_balance RENAME TO stock;
      ALTER TABLE workforce.stock DROP CONSTRAINT stock_balance_quantity_check,
        ADD CONSTRAINT stock_quantity_check CHECK (quantity >= 0 AND quantity < 'Infinity'::numeric),
        ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);
      CREATE TYPE workforce.stock_movement_type AS ENUM ('IN', 'OUT', 'TRANSFER', 'CONSUME');
      CREATE TABLE workforce.stock_movement (
        id serial PRIMARY KEY,
        type workforce.stock_movement_type NOT NULL,
        material_id integer NOT NULL REFERENCES workforce.material(id),
        from_warehouse_id integer REFERENCES workforce.warehouse(id),
        to_warehouse_id integer REFERENCES workforce.warehouse(id),
        quantity numeric NOT NULL CHECK (quantity > 0 AND quantity < 'Infinity'::numeric),
        work_order_id integer REFERENCES workforce.work_order(id),
        actor_id integer REFERENCES workforce.account(id),
        note varchar(500),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (
          (type = 'IN' AND from_warehouse_id IS NULL AND to_warehouse_id IS NOT NULL)
          OR (type IN ('OUT', 'CONSUME') AND from_warehouse_id IS NOT NULL AND to_warehouse_id IS NULL)
          OR (type = 'TRANSFER' AND from_warehouse_id IS NOT NULL AND to_warehouse_id IS NOT NULL AND from_warehouse_id <> to_warehouse_id)
        ),
        CHECK (type <> 'OUT' OR (note IS NOT NULL AND length(btrim(note)) > 0))
      );
      CREATE INDEX idx_stock_movement_material ON workforce.stock_movement(material_id, created_at);
      CREATE INDEX idx_stock_movement_source ON workforce.stock_movement(from_warehouse_id, created_at);
      CREATE INDEX idx_stock_movement_destination ON workforce.stock_movement(to_warehouse_id, created_at);

      INSERT INTO workforce.stock_movement (type, material_id, to_warehouse_id, quantity, note)
      SELECT 'IN', material_id, warehouse_id, quantity, 'Önceki stok bakiyesi'
      FROM workforce.stock;

      CREATE FUNCTION workforce.reject_stock_movement_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Stok hareketi değiştirilemez veya silinemez';
      END;
      $$;
      CREATE TRIGGER stock_movement_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
      ON workforce.stock_movement FOR EACH STATEMENT EXECUTE FUNCTION workforce.reject_stock_movement_change();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE workforce.stock_movement;
      DROP FUNCTION workforce.reject_stock_movement_change();
      DROP TYPE workforce.stock_movement_type;
      DELETE FROM workforce.stock WHERE quantity = 0;
      ALTER TABLE workforce.stock DROP COLUMN version, DROP CONSTRAINT stock_quantity_check,
        ADD CONSTRAINT stock_balance_quantity_check CHECK (quantity > 0 AND quantity < 'Infinity'::numeric);
      ALTER TABLE workforce.stock RENAME TO stock_balance;
    `);
  }
}
