import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkOrderLocationHistory1797900000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.work_order_location_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        work_order_id integer NOT NULL REFERENCES workforce.work_order(id),
        changed_by_id integer NOT NULL REFERENCES workforce.account(id),
        reason varchar(500),
        previous_location jsonb,
        new_location jsonb,
        previous_address varchar(300),
        new_address varchar(300),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_work_order_location_history_order
        ON workforce.work_order_location_history (work_order_id, created_at);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.work_order_location_history');
  }
}
