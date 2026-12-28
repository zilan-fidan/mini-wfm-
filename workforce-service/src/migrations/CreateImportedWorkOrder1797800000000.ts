import type { MigrationInterface, QueryRunner } from 'typeorm';

// Dış veri setlerinden (ör. NYC 311) aktarılan iş emirlerinin kaynağı ve kaynaktaki kimliği.
// Aynı kayıt ikinci kez aktarılmaz; --reset yalnızca bu tabloda kaydı olan iş emirlerini siler.
// İş emri silinince satır da silinir. Elle girilen ve seed:demo kayıtları bu tabloda yer almaz.
export class CreateImportedWorkOrder1797800000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE workforce.imported_work_order (
        work_order_id integer PRIMARY KEY
          REFERENCES workforce.work_order (id) ON DELETE CASCADE,
        source varchar(30) NOT NULL,
        external_id varchar(50) NOT NULL,
        imported_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_imported_work_order_source UNIQUE (source, external_id)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.imported_work_order');
  }
}
