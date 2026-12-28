import type { MigrationInterface, QueryRunner } from 'typeorm';

// Ekip silinirken iş emirlerinin team_id değeri NULL yapılmasın: geçmiş iş emirlerinin ekip bilgisi korunur.
// Uygulama, iş emri olan ekibi silmeden önce 409 döner; bu kısıt doğrudan SQL veya yarış durumlarına karşı
// son savunma hattıdır. Mevcut veri değişmez, yalnızca kısıtın ON DELETE davranışı değişir.
export class RestrictWorkOrderTeamDelete1797700000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        DROP CONSTRAINT fk_work_order_team,
        ADD CONSTRAINT fk_work_order_team
          FOREIGN KEY (team_id) REFERENCES workforce.team(id) ON DELETE RESTRICT
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE workforce.work_order
        DROP CONSTRAINT fk_work_order_team,
        ADD CONSTRAINT fk_work_order_team
          FOREIGN KEY (team_id) REFERENCES workforce.team(id) ON DELETE SET NULL
    `);
  }
}
