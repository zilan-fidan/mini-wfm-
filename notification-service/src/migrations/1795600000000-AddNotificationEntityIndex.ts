import { MigrationInterface, QueryRunner } from 'typeorm';

// İş emri detayındaki "Bildirimler" sekmesi bildirimleri bağlı kayda göre arar
export class AddNotificationEntityIndex1795600000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX "IDX_notification_entity"
        ON "notification"."notification" (entity_type, entity_id)
        WHERE entity_id IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "notification"."IDX_notification_entity"');
  }
}
