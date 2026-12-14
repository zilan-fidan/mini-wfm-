import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInventoryStockBalance1796900000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.stock_balance (
        warehouse_id integer REFERENCES workforce.warehouse(id) ON DELETE RESTRICT,
        material_id integer CONSTRAINT fk_stock_balance_material
          REFERENCES workforce.material(id) ON DELETE RESTRICT,
        quantity numeric NOT NULL CHECK (quantity > 0 AND quantity < 'Infinity'::numeric),
        PRIMARY KEY (warehouse_id, material_id)
      );
      CREATE INDEX idx_stock_balance_material ON workforce.stock_balance(material_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.stock_balance');
  }
}
