import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTeamZone1796300000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.team_zone (
        id serial PRIMARY KEY,
        team_id integer NOT NULL UNIQUE REFERENCES workforce.team(id) ON DELETE CASCADE,
        area geography(Polygon, 4326) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX team_zone_area_gist ON workforce.team_zone USING GIST (area)
    `);
    await queryRunner.query(`
      CREATE INDEX team_zone_area_geometry_gist ON workforce.team_zone USING GIST ((area::geometry))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.team_zone');
  }
}
