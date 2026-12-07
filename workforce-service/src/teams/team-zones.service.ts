import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { DataSource, type Polygon } from 'typeorm';
import { TeamZone } from './entities/team-zone.entity';
import { Team } from './entities/team.entity';

function parsePolygon(input: unknown): Polygon {
  const invalid = () => new RpcException({
    statusCode: 400,
    message: 'Geçerli bir GeoJSON Polygon gönderin. Halkalar kapalı ve en az 4 noktalı olmalı. Toplam en fazla 500 nokta [lng, lat] sırasıyla Türkiye kutusu içinde olmalı.',
  });

  if (!input || typeof input !== 'object') throw invalid();
  const { type, coordinates } = input as Partial<Polygon>;
  if (type !== 'Polygon' || !Array.isArray(coordinates) || !coordinates.length) throw invalid();

  let total = 0;
  for (const ring of coordinates) {
    if (!Array.isArray(ring) || ring.length < 4) throw invalid();
    total += ring.length;
    if (total > 500) throw invalid();

    for (const point of ring) {
      if (!Array.isArray(point) || point.length !== 2) throw invalid();
      const [lng, lat] = point;
      // İş emri konum doğrulamasındaki B28 sınırları.
      if (!Number.isFinite(lng) || !Number.isFinite(lat) ||
          lng < 25.6 || lng > 44.9 || lat < 35.8 || lat > 42.2) throw invalid();
    }

    const [firstLng, firstLat] = ring[0];
    const [lastLng, lastLat] = ring[ring.length - 1];
    if (firstLng !== lastLng || firstLat !== lastLat) throw invalid();
  }

  return { type, coordinates };
}

function zoneNotFound() {
  return new RpcException({ statusCode: 404, message: 'Ekip bölgesi bulunamadı' });
}

@Injectable()
export class TeamZonesService {
  constructor(private readonly dataSource: DataSource) {}

  async put(teamId: number, input: unknown) {
    const area = parsePolygon(input);
    const geojson = JSON.stringify(area);
    const polygon = 'ST_GeomFromGeoJSON(:geojson)';

    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      const [{ valid }] = await manager.query(
        'SELECT ST_IsValid(ST_GeomFromGeoJSON($1)) AS valid',
        [geojson],
      );
      if (!valid) {
        throw new RpcException({ statusCode: 400, message: 'Poligon geometrisi geçersiz' });
      }

      // Ayrı ekiplerin yazımları arasında da çakışma kontrolünü atomik tutar.
      await manager.query("SELECT pg_advisory_xact_lock(hashtext('workforce.team_zone'), 0)");
      const team = await manager.findOne(Team, {
        where: { id: teamId },
        lock: { mode: 'pessimistic_read' },
      });
      if (!team) throw new RpcException({ statusCode: 404, message: 'Ekip bulunamadı' });

      const zones = manager.getRepository(TeamZone);
      const overlap = await zones.createQueryBuilder('zone')
        .innerJoin('zone.team', 'team')
        .select('team.name', 'name')
        .where('zone.teamId <> :teamId', { teamId })
        .andWhere(`ST_Intersects(zone.area::geometry, ${polygon})`, { geojson })
        .andWhere(`ST_Relate(zone.area::geometry, ${polygon}, 'T********')`)
        .orderBy('zone.teamId', 'ASC')
        .limit(1)
        .getRawOne<{ name: string }>();

      if (overlap) {
        throw new RpcException({
          statusCode: 409,
          message: `Bölge, ${overlap.name} ekibinin bölgesiyle çakışıyor`,
        });
      }

      await zones.upsert({ teamId, area }, ['teamId']);
      return zones.findOneByOrFail({ teamId });
    });
  }

  async findOne(teamId: number) {
    const zone = await this.dataSource.getRepository(TeamZone).findOneBy({ teamId });
    if (!zone) throw zoneNotFound();
    return zone;
  }

  findAll() {
    return this.dataSource.getRepository(TeamZone).find({ order: { teamId: 'ASC' } });
  }

  async remove(teamId: number) {
    const result = await this.dataSource.getRepository(TeamZone).delete({ teamId });
    if (!result.affected) throw zoneNotFound();
    return true;
  }
}
