import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkOrderOutbox1795600000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.work_order_outbox (
        id bigserial PRIMARY KEY,
        payload jsonb NOT NULL,
        available_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_work_order_outbox_ready
        ON workforce.work_order_outbox (available_at, id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.work_order_outbox');
  }
}
