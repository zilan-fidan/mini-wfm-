import { Module } from '@nestjs/common';
import { RedisModule } from '../common/redis/redis.module';
import { GeoController } from './geo.controller';
import { GeocodeService } from './geocode.service';
import { NominatimClient } from './nominatim.client';

@Module({
  imports: [RedisModule],
  controllers: [GeoController],
  providers: [GeocodeService, NominatimClient],
})
export class GeoModule {}
