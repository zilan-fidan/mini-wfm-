import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkOrderMaterial1797100000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.work_order_material (
        work_order_id integer REFERENCES workforce.work_order(id) ON DELETE CASCADE,
        material_id integer REFERENCES workforce.material(id) ON DELETE RESTRICT,
        quantity numeric NOT NULL CHECK (quantity > 0 AND quantity <= 1000000000 AND quantity = trunc(quantity, 6)),
        PRIMARY KEY (work_order_id, material_id)
      );
      CREATE INDEX idx_work_order_material_material ON workforce.work_order_material(material_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.work_order_material');
  }
}
