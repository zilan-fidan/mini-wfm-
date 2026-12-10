import { Body, Controller, Get, HttpCode, Inject, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiNotFoundResponse, ApiOperation, ApiTags,} from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';
import { RadiusQueryDto } from '../work-orders/dto/spatial-work-orders-query.dto';
import { LiveStaffLocationsQueryDto, RecordStaffLocationDto } from './dto/staff-location.dto';

@ApiTags('staff-locations')
@ApiBearerAuth('access-token')
@Controller()
export class StaffLocationsController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Roles(Role.ADMIN)
  @Post('workforce-users/:id/location')
  @HttpCode(200)
  @ApiOperation({ summary: 'Personelin son konumunu kaydeder' })
  @ApiBadRequestResponse({ description: 'Geçersiz koordinat veya konum zamanı' })
  @ApiNotFoundResponse({ description: 'Personel bulunamadı' })
  @ApiConflictResponse({ description: 'Personel pasif' })
  record(@Param('id', ParseIntPipe) id: number, @Body() location: RecordStaffLocationDto) {
    return this.client.send('recordStaffLocation', { id, location });
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('live/locations')
  @ApiOperation({ summary: 'Son beş dakikada konumu alınan personeli listeler' })
  findLive(@Query() { teamId }: LiveStaffLocationsQueryDto) {
    return this.client.send('findLiveStaffLocations', { teamId });
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('work-orders/:id/nearby-staff')
  @ApiOperation({ summary: 'İş emrine yakın çevrimiçi personeli mesafeye göre sıralar' })
  @ApiNotFoundResponse({ description: 'İş emri bulunamadı' })
  @ApiConflictResponse({ description: 'İş emrinin konumu yok' })
  findNearby(@Param('id', ParseIntPipe) id: number, @Query() { radius }: RadiusQueryDto) {
    return this.client.send('findNearbyStaff', { id, radius });
  }
}
