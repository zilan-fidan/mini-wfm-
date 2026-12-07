import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { TeamZonesService } from './team-zones.service';

@Controller()
export class TeamZonesController {
  constructor(private readonly zones: TeamZonesService) {}

  @MessagePattern('putTeamZone')
  put(@Payload() { teamId, area }: { teamId: number; area: unknown }) {
    return this.zones.put(teamId, area);
  }

  @MessagePattern('findTeamZone')
  findOne(@Payload() teamId: number) {
    return this.zones.findOne(teamId);
  }

  @MessagePattern('findAllZones')
  findAll() {
    return this.zones.findAll();
  }

  @MessagePattern('removeTeamZone')
  remove(@Payload() teamId: number) {
    return this.zones.remove(teamId);
  }
}
