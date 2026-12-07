import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseIntPipe, Put } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiNotFoundResponse, ApiTags,} from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';

@ApiTags('zones')
@ApiBearerAuth('access-token')
@Controller()
export class ZonesController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Roles(Role.ADMIN, Role.PLANNER)
  @Put('teams/:id/zone')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['type', 'coordinates'],
      properties: {
        type: { type: 'string', enum: ['Polygon'] },
        coordinates: {
          type: 'array',
          items: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
          example: [[[29, 41], [29.01, 41], [29.01, 41.01], [29, 41.01], [29, 41]]],
          description: 'Her konum [lng, lat] sırasındadır.',
        },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Geçersiz GeoJSON Polygon' })
  @ApiNotFoundResponse({ description: 'Ekip bulunamadı' })
  @ApiConflictResponse({ description: 'Başka bir ekibin bölgesiyle çakışıyor' })
  put(@Param('id', ParseIntPipe) teamId: number, @Body() area: unknown) {
    return this.client.send('putTeamZone', { teamId, area });
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('teams/:id/zone')
  @ApiNotFoundResponse({ description: 'Ekip bölgesi bulunamadı' })
  findOne(@Param('id', ParseIntPipe) teamId: number) {
    return this.client.send('findTeamZone', teamId);
  }

  @Roles(Role.ADMIN, Role.PLANNER)
  @Delete('teams/:id/zone')
  @HttpCode(204)
  @ApiNotFoundResponse({ description: 'Ekip bölgesi bulunamadı' })
  remove(@Param('id', ParseIntPipe) teamId: number) {
    return this.client.send('removeTeamZone', teamId);
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('zones')
  findAll() {
    return this.client.send('findAllZones', {});
  }
}
