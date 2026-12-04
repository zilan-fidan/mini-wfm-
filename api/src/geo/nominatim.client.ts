import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../config/env.validation';

export type GeocodeResult = {
  label: string;
  location: { lat: number; lng: number };
};

type NominatimPlace = {
  display_name: string;
  lat: string;
  lon: string;
};

@Injectable()
export class NominatimClient {
  private lastRequestAt = -Infinity;
  private nextRequest = Promise.resolve();

  constructor(private readonly config: ConfigService<ApiEnv>) {}

  async search(query: string): Promise<GeocodeResult[]> {
    const baseUrl = this.config.get('NOMINATIM_BASE_URL', { infer: true });
    if (!baseUrl) {
      throw new ServiceUnavailableException(
        'Adres arama servisi yapılandırılmamış.',
      );
    }

    const url = new URL(
      'search',
      baseUrl.endsWith('/') ? baseUrl : baseUrl + '/',
    );
    url.search = new URLSearchParams({
      q: query,
      countrycodes: 'tr',
      limit: '5',
      format: 'jsonv2',
    }).toString();

    // Her çağrı sıraya girer. Süre, dış isteğin başladığı anda kaydedilir.
    const response = this.nextRequest.then(async () => {
      const waitMs = this.lastRequestAt + 1000 - performance.now();
      if (waitMs > 0) {
        await new Promise<void>((resolve) =>
          setTimeout(resolve, Math.ceil(waitMs)),
        );
      }
      this.lastRequestAt = performance.now();
      return this.fetchResults(url);
    });
    this.nextRequest = response.then(
      () => undefined,
      () => undefined,
    );
    return response;
  }

  private async fetchResults(url: URL): Promise<GeocodeResult[]> {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mini-WFM/1.0 (interactive address search)' },
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('Nominatim HTTP error');
      const places: unknown = await response.json();
      if (!Array.isArray(places)) throw new Error('Invalid Nominatim response');

      return (places.slice(0, 5) as NominatimPlace[]).map((place) => {
        if (
          typeof place?.display_name !== 'string' ||
          !place.display_name.trim() ||
          typeof place.lat !== 'string' ||
          !place.lat.trim() ||
          typeof place.lon !== 'string' ||
          !place.lon.trim()
        )
          throw new Error('Invalid Nominatim place');

        const lat = Number(place.lat);
        const lng = Number(place.lon);
        if (
          !Number.isFinite(lat) ||
          Math.abs(lat) > 90 ||
          !Number.isFinite(lng) ||
          Math.abs(lng) > 180
        ) {
          throw new Error('Invalid Nominatim coordinates');
        }
        return { label: place.display_name, location: { lat, lng } };
      });
    } catch {
      throw new ServiceUnavailableException(
        'Adres arama servisine şu anda ulaşılamıyor.',
      );
    }
  }
}
