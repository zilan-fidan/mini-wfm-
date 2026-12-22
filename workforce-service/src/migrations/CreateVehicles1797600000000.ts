import type { MigrationInterface, QueryRunner } from 'typeorm';

// Araç filosu: plaka, tip, kilometre, takip cihazı ve kullanım durumu.
// Araç bir ekibe ve (stok taşıyorsa) o ekibin araç deposuna bağlanabilir; depo/stok mantığı değişmez.
export class CreateVehicles1797600000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE workforce.vehicle_type AS ENUM ('PICKUP_4X4', 'BUCKET_TRUCK', 'VAN', 'CAR', 'TRUCK');
      CREATE TYPE workforce.vehicle_status AS ENUM ('IN_SERVICE', 'MAINTENANCE', 'OUT_OF_SERVICE');
      CREATE TABLE workforce.vehicle (
        id serial PRIMARY KEY,
        plate varchar(12) NOT NULL CONSTRAINT uq_vehicle_plate UNIQUE,
        name varchar(100) NOT NULL,
        type workforce.vehicle_type NOT NULL,
        status workforce.vehicle_status NOT NULL DEFAULT 'IN_SERVICE',
        odometer_km integer CHECK (odometer_km >= 0),
        tracking_device_id varchar(100),
        contractor varchar(200),
        team_id integer REFERENCES workforce.team(id) ON DELETE SET NULL,
        warehouse_id integer CONSTRAINT uq_vehicle_warehouse UNIQUE
          REFERENCES workforce.warehouse(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_vehicle_team ON workforce.vehicle(team_id);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE workforce.vehicle;
      DROP TYPE workforce.vehicle_status;
      DROP TYPE workforce.vehicle_type;
    `);
  }
}
