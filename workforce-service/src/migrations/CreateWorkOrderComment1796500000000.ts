import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWorkOrderComment1796500000000 implements MigrationInterface {
  name = 'CreateWorkOrderComment1796500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "workforce"."work_order_comment" (
        "id" SERIAL PRIMARY KEY,
        "work_order_id" integer NOT NULL REFERENCES "workforce"."work_order"("id") ON DELETE CASCADE,
        "author_id" integer NOT NULL REFERENCES "workforce"."account"("id") ON DELETE RESTRICT,
        "body" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "CHK_work_order_comment_body_length" CHECK (char_length("body") BETWEEN 1 AND 2000)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_work_order_comment_order_created_id"
      ON "workforce"."work_order_comment" ("work_order_id", "created_at", "id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "workforce"."work_order_comment"');
  }
}
