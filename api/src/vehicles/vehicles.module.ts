import { Body, Controller, Get, Inject, Module, Param, Patch, Post } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';
import { InventoryIdPipe } from '../inventory/inventory-id.pipe';
import { CreateVehicleDto, UpdateVehicleDto } from './vehicles.dto';

@ApiTags('vehicles')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('vehicles')
export class VehiclesController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  @ApiOperation({ summary: 'Araçları listeler', description: 'İş durumu, aracın ekibinin devam eden işinden hesaplanır.' })
  list() {
    return this.client.send('vehicles.list', {});
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Araç oluşturur (ADMIN)' })
  create(@Body() input: CreateVehicleDto) {
    return this.client.send('vehicles.create', input);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Aracı günceller (ADMIN)' })
  update(@Param('id', InventoryIdPipe) id: number, @Body() input: UpdateVehicleDto) {
    return this.client.send('vehicles.update', { id, input });
  }
}

@Module({ controllers: [VehiclesController] })
export class VehiclesModule {}
