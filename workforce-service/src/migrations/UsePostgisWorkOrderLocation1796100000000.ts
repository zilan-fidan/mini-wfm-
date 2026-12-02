import { MigrationInterface, QueryRunner } from 'typeorm';

export class UsePostgisWorkOrderLocation1796100000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        ADD COLUMN location geography(Point, 4326),
        ADD COLUMN address varchar(300);

      UPDATE workforce.work_order
      SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
      WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

      CREATE INDEX work_order_location_gist ON workforce.work_order USING GIST (location);

      ALTER TABLE workforce.work_order
        DROP CONSTRAINT work_order_valid_location,
        DROP COLUMN latitude,
        DROP COLUMN longitude;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        ADD COLUMN latitude double precision,
        ADD COLUMN longitude double precision;

      UPDATE workforce.work_order
      SET latitude = ST_Y(location::geometry),
          longitude = ST_X(location::geometry)
      WHERE location IS NOT NULL;

      DROP INDEX workforce.work_order_location_gist;

      ALTER TABLE workforce.work_order
        ADD CONSTRAINT work_order_valid_location CHECK (
          (latitude IS NULL AND longitude IS NULL) OR
          (latitude IS NOT NULL AND longitude IS NOT NULL
            AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
        ),
        DROP COLUMN location,
        DROP COLUMN address;
    `);
  }
}
