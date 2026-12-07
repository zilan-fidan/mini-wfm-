import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkforceUserLocation1796400000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.workforce_user_location (
        workforce_user_id integer PRIMARY KEY REFERENCES workforce.workforce_user(id) ON DELETE CASCADE,
        location geography(Point, 4326) NOT NULL,
        recorded_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX workforce_user_location_gist
      ON workforce.workforce_user_location USING GIST (location)
    `);
    await queryRunner.query(`
      CREATE INDEX workforce_user_location_recorded_at
      ON workforce.workforce_user_location (recorded_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.workforce_user_location');
  }
}
