import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkOrderLocation1795900000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        ADD COLUMN latitude double precision,
        ADD COLUMN longitude double precision,
        ADD CONSTRAINT work_order_valid_location CHECK (
          (latitude IS NULL AND longitude IS NULL) OR
          (latitude IS NOT NULL AND longitude IS NOT NULL
            AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        DROP CONSTRAINT work_order_valid_location,
        DROP COLUMN latitude,
        DROP COLUMN longitude
    `);
  }
}
