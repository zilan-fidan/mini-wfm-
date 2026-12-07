import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { DataSource, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { STAFF_LOCATION_QUERY } from '../common/geo/location-query.logger';
import { Team } from '../teams/entities/team.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkforceUser } from './entities/workforce-user.entity';
import { WorkforceUserLocation } from './entities/workforce-user-location.entity';

export type StaffLocationInput = { lat: number; lng: number; recordedAt: string };

type StaffLocation = {
  id: number;
  firstname: string;
  lastname: string;
  team: { id: number; name: string } | null;
  location: { lat: number; lng: number };
  recordedAt: Date;
};

type NearbyStaff = StaffLocation & { distanceM: number };
type NearbyRow = { hasLocation: boolean } & (NearbyStaff | { id: null });

const ONLINE = "person.is_active AND loc.recorded_at >= statement_timestamp() - interval '5 minutes'";
const STAFF_FIELDS = `
  person.id, person.name AS firstname, person.lastname,
  CASE WHEN team.id IS NOT NULL
    THEN json_build_object('id', team.id, 'name', team.name) END AS team,
  json_build_object('lat', ST_Y(loc.location::geometry), 'lng', ST_X(loc.location::geometry)) AS location,
  loc.recorded_at AS "recordedAt"
`;

@Injectable()
export class StaffLocationsService {
  constructor(private readonly dataSource: DataSource) {}

  async record(id: number, { lat, lng, recordedAt }: StaffLocationInput) {
    this.validateId(id);
    const [{ status, updated }] = await this.query<{ status: number; updated: boolean }>(`
      WITH person AS (
        SELECT is_active FROM ${this.table(WorkforceUser)} WHERE id = $1 FOR SHARE
      ), reading AS (
        SELECT $4::timestamptz <= statement_timestamp() + interval '1 minute' AS allowed
      ), saved AS (
        INSERT INTO ${this.table(WorkforceUserLocation)} AS current_location
          (workforce_user_id, location, recorded_at, updated_at)
        SELECT $1, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, clock_timestamp()
        FROM person CROSS JOIN reading
        WHERE person.is_active AND reading.allowed
        ON CONFLICT (workforce_user_id) DO UPDATE
        SET location = EXCLUDED.location, recorded_at = EXCLUDED.recorded_at,
            updated_at = clock_timestamp()
        WHERE EXCLUDED.recorded_at > current_location.recorded_at
        RETURNING workforce_user_id
      )
      SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM person) THEN 404
        WHEN NOT (SELECT is_active FROM person) THEN 409
        WHEN NOT (SELECT allowed FROM reading) THEN 400
        ELSE 200
      END AS status, EXISTS (SELECT 1 FROM saved) AS updated
    `, [id, lng, lat, recordedAt]);

    if (status === 404) throw new RpcException({ statusCode: status, message: 'Personel bulunamadı' });
    if (status === 409) throw new RpcException({ statusCode: status, message: 'Personel pasif' });
    if (status === 400) {
      throw new RpcException({ statusCode: status, message: 'Konum zamanı bir dakikadan fazla ileride olamaz' });
    }
    return { updated };
  }

  findLive(teamId?: number) {
    return this.query<StaffLocation>(`
      SELECT ${STAFF_FIELDS}
      ${this.staffFrom()}
      WHERE ${ONLINE} AND ($1::integer IS NULL OR person.team_id = $1)
      ORDER BY person.id
    `, [teamId ?? null]);
  }

  async findNearby(workOrderId: number, radius: number) {
    this.validateId(workOrderId);
    const rows = await this.query<NearbyRow>(`
      SELECT wo.location IS NOT NULL AS "hasLocation", staff.*
      FROM ${this.table(WorkOrder)} AS wo
      LEFT JOIN LATERAL (
        SELECT ${STAFF_FIELDS}, ST_Distance(loc.location, wo.location) AS "distanceM"
        ${this.staffFrom()}
        WHERE ${ONLINE} AND ST_DWithin(loc.location, wo.location, $2)
      ) AS staff ON true
      WHERE wo.id = $1
      ORDER BY staff."distanceM", staff.id
    `, [workOrderId, radius]);

    if (!rows.length) throw new RpcException({ statusCode: 404, message: 'İş emri bulunamadı' });
    if (!rows[0].hasLocation) {
      throw new RpcException({ statusCode: 409, message: 'İş emrinin konumu yok' });
    }
    return rows.flatMap((row) => {
      if (row.id === null) return [];
      const { hasLocation: _hasLocation, ...staff } = row;
      return [staff];
    });
  }

  private staffFrom() {
    return `
      FROM ${this.table(WorkforceUserLocation)} AS loc
      JOIN ${this.table(WorkforceUser)} AS person ON person.id = loc.workforce_user_id
      LEFT JOIN ${this.table(Team)} AS team ON team.id = person.team_id
    `;
  }

  private table(target: EntityTarget<ObjectLiteral>) {
    const { schema, tableName } = this.dataSource.getMetadata(target);
    return (schema ? [schema, tableName] : [tableName])
      .map((part) => this.dataSource.driver.escape(part)).join('.');
  }

  private validateId(id: number) {
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
      throw new RpcException({ statusCode: 400, message: 'Geçerli bir ID girilmelidir' });
    }
  }

  private async query<T>(sql: string, parameters: unknown[]): Promise<T[]> {
    try {
      return await this.dataSource.query<T[]>(`${STAFF_LOCATION_QUERY}${sql}`, parameters);
    } catch {
      // Sürücü hatası koordinatları ve bağlanan parametreleri içerebilir.
      throw new RpcException({ statusCode: 500, message: 'Personel konum sorgusu başarısız' });
    }
  }
}
