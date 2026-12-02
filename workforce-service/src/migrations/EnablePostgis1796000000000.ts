import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnablePostgis1796000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
          CREATE EXTENSION IF NOT EXISTS postgis;
          COMMENT ON EXTENSION postgis IS 'Installed by EnablePostgis1796000000000';
        END IF;
      END $$;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_extension
          WHERE extname = 'postgis'
            AND obj_description(oid, 'pg_extension') = 'Installed by EnablePostgis1796000000000'
        ) THEN
          DROP EXTENSION postgis;
        END IF;
      END $$;
    `);
  }
}
