import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TeamsService } from './teams.service';
import { TeamsController } from './teams.controller';
import { Team } from './entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { WorkOrdersModule } from '../work-orders/work-orders.module';

import { TeamZone } from './entities/team-zone.entity';
import { TeamZonesController } from './team-zones.controller';
import { TeamZonesService } from './team-zones.service';

@Module({
  imports: [TypeOrmModule.forFeature([Team, WorkforceUser, TeamZone]), WorkOrdersModule,],
  controllers: [TeamsController, TeamZonesController],
  providers: [TeamsService, TeamZonesService],
})
export class TeamsModule {}
