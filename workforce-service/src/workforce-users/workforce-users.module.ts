import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorkforceUsersController } from './workforce-users.controller';
import { WorkforceUser } from './entities/workforce-user.entity';
import { WorkforceUsersService } from './workforce-users.service';

import { WorkforceUserLocation } from './entities/workforce-user-location.entity';
import { StaffLocationsController } from './staff-locations.controller';
import { StaffLocationsService } from './staff-locations.service';

@Module({
  imports: [TypeOrmModule.forFeature([WorkforceUser, WorkforceUserLocation])],
  controllers: [WorkforceUsersController, StaffLocationsController],
  providers: [WorkforceUsersService, StaffLocationsService],
})
export class WorkforceUsersModule {}
