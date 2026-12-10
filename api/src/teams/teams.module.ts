import { Module } from '@nestjs/common';
import { ZonesController } from './zones.controller';
import { TeamsController } from './teams.controller';

// WORKFORCE_SERVICE istemcisi AppModule'de global olarak kaydedilir
@Module({
  controllers: [TeamsController, ZonesController],
})
export class TeamsModule {}
