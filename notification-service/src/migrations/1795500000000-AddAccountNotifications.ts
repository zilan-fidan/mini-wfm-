import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAccountNotifications1795500000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification"."notification"
        ALTER COLUMN workforce_user_id DROP NOT NULL,
        ADD COLUMN account_id integer,
        ADD COLUMN read_at timestamptz,
        ADD COLUMN entity_type varchar(50),
        ADD COLUMN entity_id integer,
        ADD CONSTRAINT "UQ_notification_event_account" UNIQUE (event_id, account_id),
        ADD CONSTRAINT "CHK_notification_recipient"
          CHECK ((account_id IS NULL) <> (workforce_user_id IS NULL))
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_notification_account_read"
        ON "notification"."notification" (account_id, read_at)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX "notification"."IDX_notification_account_read"');
    await queryRunner.query('DELETE FROM "notification"."notification" WHERE account_id IS NOT NULL');
    await queryRunner.query(`
      ALTER TABLE "notification"."notification"
        DROP CONSTRAINT "CHK_notification_recipient",
        DROP CONSTRAINT "UQ_notification_event_account",
        DROP COLUMN account_id,
        DROP COLUMN read_at,
        DROP COLUMN entity_type,
        DROP COLUMN entity_id,
        ALTER COLUMN workforce_user_id SET NOT NULL
    `);
  }
}
