import { MigrationInterface, QueryRunner } from 'typeorm';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';

export class CreateTeamMembership1795700000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    const schema = this.schema(queryRunner);
    await queryRunner.query(`
      CREATE TABLE ${schema}.team_membership (
        id bigserial PRIMARY KEY,
        workforce_user_id integer NOT NULL REFERENCES ${schema}.workforce_user(id) ON DELETE CASCADE,
        team_id integer NOT NULL,
        started_at timestamptz NOT NULL,
        ended_at timestamptz,
        CHECK (ended_at >= started_at)
      );

      CREATE INDEX team_membership_user_start_idx
        ON ${schema}.team_membership (workforce_user_id, started_at);
      CREATE UNIQUE INDEX team_membership_open_idx
        ON ${schema}.team_membership (workforce_user_id) WHERE ended_at IS NULL;

      CREATE FUNCTION ${schema}.record_team_membership() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        changed_at timestamptz;
        closed_at timestamptz;
      BEGIN
        IF TG_OP = 'UPDATE' THEN
          IF NEW.team_id IS NOT DISTINCT FROM OLD.team_id THEN
            RETURN NEW;
          END IF;
        END IF;

        changed_at := clock_timestamp();

        UPDATE ${schema}.team_membership
        SET ended_at = GREATEST(started_at, changed_at)
        WHERE workforce_user_id = NEW.id AND ended_at IS NULL
        RETURNING ended_at INTO closed_at;

        IF NEW.team_id IS NOT NULL THEN
          INSERT INTO ${schema}.team_membership (workforce_user_id, team_id, started_at)
          VALUES (NEW.id, NEW.team_id, COALESCE(closed_at, changed_at));
        END IF;
        RETURN NEW;
      END;
      $$;

      CREATE TRIGGER record_team_membership
        AFTER INSERT OR UPDATE OF team_id ON ${schema}.workforce_user
        FOR EACH ROW EXECUTE FUNCTION ${schema}.record_team_membership();

      INSERT INTO ${schema}.team_membership (workforce_user_id, team_id, started_at)
      SELECT id, team_id, '-infinity'::timestamptz
      FROM ${schema}.workforce_user
      WHERE team_id IS NOT NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const schema = this.schema(queryRunner);
    await queryRunner.query(`
      DROP TRIGGER record_team_membership ON ${schema}.workforce_user;
      DROP FUNCTION ${schema}.record_team_membership();
      DROP TABLE ${schema}.team_membership;
    `);
  }

  private schema(queryRunner: QueryRunner): string {
    const schema = queryRunner.connection.getMetadata(WorkforceUser).schema ?? 'workforce';
    return queryRunner.connection.driver.escape(schema);
  }
}
