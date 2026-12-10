import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { StaffLocationsService, type StaffLocationInput } from './staff-locations.service';

@Controller()
export class StaffLocationsController {
  constructor(private readonly locations: StaffLocationsService) {}

  @MessagePattern('recordStaffLocation')
  record(@Payload() { id, location }: { id: number; location: StaffLocationInput }) {
    return this.locations.record(id, location);
  }

  @MessagePattern('findLiveStaffLocations')
  findLive(@Payload() { teamId }: { teamId?: number }) {
    return this.locations.findLive(teamId);
  }

  @MessagePattern('findNearbyStaff')
  findNearby(@Payload() { id, radius }: { id: number; radius: number }) {
    return this.locations.findNearby(id, radius);
  }
}
