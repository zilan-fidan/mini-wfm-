import { Injectable } from '@nestjs/common';
import { RedisService } from '../common/redis/redis.service';
import { GeocodeResult, NominatimClient } from './nominatim.client';

const DAY_SECONDS = 86400;

export function normalizeGeocodeQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
}

@Injectable()
export class GeocodeService {
  private readonly pending = new Map<string, Promise<GeocodeResult[]>>();

  constructor(
    private readonly redis: RedisService,
    private readonly nominatim: NominatimClient,
  ) {}

  async search(
    query: string,
  ): Promise<{ results: GeocodeResult[]; source: 'cache' | 'provider' }> {
    const key = `geo:geocode:v1:${normalizeGeocodeQuery(query)}`;
    try {
      const cached = await this.redis.get(key);
      if (cached !== null) {
        const results: unknown = JSON.parse(cached);
        if (Array.isArray(results)) return { results, source: 'cache' };
      }
    } catch {
      // Redis erişilemezse arama sağlayıcı üzerinden devam eder.
    }

    let request = this.pending.get(key);
    if (!request) {
      request = this.fetchAndCache(key, query).finally(() =>
        this.pending.delete(key),
      );
      this.pending.set(key, request);
    }
    return { results: await request, source: 'provider' };
  }

  private async fetchAndCache(
    key: string,
    query: string,
  ): Promise<GeocodeResult[]> {
    const results = await this.nominatim.search(query);
    try {
      await this.redis.set(
        key,
        JSON.stringify(results),
        (results.length ? 30 : 1) * DAY_SECONDS,
      );
    } catch {
      // Önbelleğe yazma hatası başarılı sağlayıcı yanıtını etkilemez.
    }
    return results;
  }
}
