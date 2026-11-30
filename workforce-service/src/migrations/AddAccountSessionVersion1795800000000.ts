import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAccountSessionVersion1795800000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE workforce.account ADD COLUMN session_version integer NOT NULL DEFAULT 0');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE workforce.account DROP COLUMN session_version');
  }
}
