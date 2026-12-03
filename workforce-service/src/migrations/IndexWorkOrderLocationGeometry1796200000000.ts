import { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexWorkOrderLocationGeometry1796200000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX work_order_location_geometry_gist
      ON workforce.work_order USING GIST ((location::geometry))
      WHERE location IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX workforce.work_order_location_geometry_gist');
  }
}
