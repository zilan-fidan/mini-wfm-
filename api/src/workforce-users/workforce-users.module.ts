import { Module } from '@nestjs/common';
import { StaffLocationsController } from './staff-locations.controller';
import { WorkforceUsersController } from './workforce-users.controller';

// WORKFORCE_SERVICE istemcisi AppModule'de global olarak kaydedilir
@Module({
  controllers: [WorkforceUsersController, StaffLocationsController],
})
export class WorkforceUsersModule {}
