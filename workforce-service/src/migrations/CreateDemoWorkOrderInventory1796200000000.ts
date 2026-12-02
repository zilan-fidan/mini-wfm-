import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDemoWorkOrderInventory1796200000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.demo_work_order (
        work_order_id integer PRIMARY KEY
          REFERENCES workforce.work_order (id) ON DELETE CASCADE,
        work_order_code varchar(20) NOT NULL
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.demo_work_order');
  }
}
