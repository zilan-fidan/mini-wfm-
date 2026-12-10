import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkOrderAttachment1796600000000 implements MigrationInterface {
  name = 'CreateWorkOrderAttachment1796600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "workforce"."work_order_attachment" (
        "id" SERIAL PRIMARY KEY,
        "work_order_id" integer NOT NULL REFERENCES "workforce"."work_order"("id") ON DELETE RESTRICT,
        "uploaded_by_id" integer NOT NULL REFERENCES "workforce"."account"("id") ON DELETE RESTRICT,
        "original_name" varchar(255) NOT NULL,
        "stored_name" uuid NOT NULL UNIQUE,
        "mime_type" varchar(50) NOT NULL,
        "size_bytes" integer NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "CHK_work_order_attachment_mime" CHECK ("mime_type" IN ('image/jpeg', 'image/png', 'application/pdf')),
        CONSTRAINT "CHK_work_order_attachment_size" CHECK ("size_bytes" BETWEEN 1 AND 5242880)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_work_order_attachment_order_id"
      ON "workforce"."work_order_attachment" ("work_order_id", "id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "workforce"."work_order_attachment"');
  }
}
