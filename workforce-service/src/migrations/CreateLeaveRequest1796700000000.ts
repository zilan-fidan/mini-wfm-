import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLeaveRequest1796700000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("CREATE TYPE workforce.leave_type AS ENUM ('ANNUAL', 'SICK', 'UNPAID', 'OTHER')");
    await queryRunner.query("CREATE TYPE workforce.leave_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED')");
    await queryRunner.query(`
      CREATE TABLE workforce.leave_request (
        id serial PRIMARY KEY,
        workforce_user_id integer NOT NULL REFERENCES workforce.workforce_user(id),
        type workforce.leave_type NOT NULL,
        start_date date NOT NULL,
        end_date date NOT NULL,
        workdays numeric(4,1) NOT NULL,
        reason varchar(500),
        status workforce.leave_status NOT NULL DEFAULT 'PENDING',
        created_by_id integer NOT NULL REFERENCES workforce.account(id),
        decided_by_id integer REFERENCES workforce.account(id),
        decided_at timestamptz,
        decision_note varchar(500),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (end_date - start_date BETWEEN 0 AND 30),
        CHECK (workdays > 0)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX idx_leave_request_person_dates ON workforce.leave_request
        (workforce_user_id, start_date, end_date) WHERE status IN ('PENDING', 'APPROVED')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE workforce.leave_request');
    await queryRunner.query('DROP TYPE workforce.leave_status');
    await queryRunner.query('DROP TYPE workforce.leave_type');
  }
}
