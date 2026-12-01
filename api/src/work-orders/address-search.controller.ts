import { BadRequestException, Controller, Get, Query, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';

type PhotonFeature = {
  geometry?: { type?: string; coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
  };
};

@ApiTags('work-orders')
@ApiBearerAuth('access-token')
@Controller('work-order-addresses')
export class AddressSearchController {
  @Get()
  @Roles(Role.ADMIN, Role.PLANNER)
  @ApiOperation({ summary: 'İş emri için adres arar' })
  @ApiQuery({ name: 'q', type: String })
  async search(@Query('q') input: unknown) {
    const query = typeof input === 'string' ? input.trim() : '';
    if (query.length < 3 || query.length > 160) {
      throw new BadRequestException('Adres 3 ile 160 karakter arasında olmalıdır.');
    }

    try {
      const url = new URL(process.env.PHOTON_SEARCH_URL || 'https://photon.komoot.io/api/');
      url.searchParams.set('q', query);
      url.searchParams.set('limit', '6');
      url.searchParams.set('lat', '41.0082');
      url.searchParams.set('lon', '28.9784');
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Photon search failed');

      const { features } = await response.json() as { features: PhotonFeature[] };
      return features.flatMap(({ geometry, properties }) => {
        if (geometry?.type !== 'Point' || !geometry.coordinates || !properties) return [];
        const [longitude, latitude] = geometry.coordinates;
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
            !Number.isFinite(longitude) || Math.abs(longitude) > 180) return [];

        const { name, street, housenumber, district, city, state, country } = properties;
        const streetAddress = [street, housenumber].filter(Boolean).join(' ');
        const label = [...new Set([name, streetAddress, district, city, state, country].filter(Boolean))].join(', ');
        return label ? [{ latitude, longitude, label }] : [];
      });
    } catch {
      throw new ServiceUnavailableException('Adres arama servisine şu anda ulaşılamıyor.');
    }
  }
}
