import { Body, Controller, Delete, Get, HttpCode, Inject, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { InventoryIdPipe } from './inventory-id.pipe';
import { WORKFORCE_SERVICE } from '../constants';
import {
  CreateMaterialDto, CreateWarehouseDto, ReplaceComponentsDto, ReplaceSubstitutesDto,
  UpdateMaterialDto, UpdateWarehouseDto, UpdateWarehouseLinkDto, WarehouseLinkDto,
} from './inventory.dto';

@ApiTags('warehouses')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('warehouses')
class WarehousesController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  list() {
    return this.client.send('inventory.warehouses.list', {});
  }

  @Get(':id')
  get(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.warehouses.get', id);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() input: CreateWarehouseDto) {
    return this.client.send('inventory.warehouses.create', input);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(@Param('id', InventoryIdPipe) id: number, @Body() input: UpdateWarehouseDto) {
    return this.client.send('inventory.warehouses.update', { id, input });
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  delete(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.warehouses.delete', id);
  }

  @Get(':id/links')
  listLinks(@Param('id', InventoryIdPipe) fromWarehouseId: number) {
    return this.client.send('inventory.links.list', fromWarehouseId);
  }

  @Get(':id/links/:toWarehouseId')
  getLink(@Param('id', InventoryIdPipe) fromWarehouseId: number, @Param('toWarehouseId', InventoryIdPipe) toWarehouseId: number) {
    return this.client.send('inventory.links.get', { fromWarehouseId, toWarehouseId });
  }

  @Post(':id/links')
  @Roles(Role.ADMIN)
  createLink(@Param('id', InventoryIdPipe) fromWarehouseId: number, @Body() input: WarehouseLinkDto) {
    return this.client.send('inventory.links.create', { fromWarehouseId, ...input });
  }

  @Patch(':id/links/:toWarehouseId')
  @Roles(Role.ADMIN)
  updateLink(
    @Param('id', InventoryIdPipe) fromWarehouseId: number,
    @Param('toWarehouseId', InventoryIdPipe) toWarehouseId: number,
    @Body() input: UpdateWarehouseLinkDto,
  ) {
    return this.client.send('inventory.links.update', { fromWarehouseId, toWarehouseId, ...input });
  }

  @Delete(':id/links/:toWarehouseId')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  deleteLink(@Param('id', InventoryIdPipe) fromWarehouseId: number, @Param('toWarehouseId', InventoryIdPipe) toWarehouseId: number) {
    return this.client.send('inventory.links.delete', { fromWarehouseId, toWarehouseId });
  }
}

@ApiTags('materials')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('materials')
class MaterialsController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  list() {
    return this.client.send('inventory.materials.list', {});
  }

  @Get(':id')
  get(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.materials.get', id);
  }

  @Post()
  @Roles(Role.ADMIN)
  create(@Body() input: CreateMaterialDto) {
    return this.client.send('inventory.materials.create', input);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  update(@Param('id', InventoryIdPipe) id: number, @Body() input: UpdateMaterialDto) {
    return this.client.send('inventory.materials.update', { id, input });
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(204)
  delete(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.materials.delete', id);
  }

  @Get(':id/components')
  listComponents(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.components.list', id);
  }

  @Put(':id/components')
  @Roles(Role.ADMIN)
  replaceComponents(@Param('id', InventoryIdPipe) id: number, @Body() input: ReplaceComponentsDto) {
    return this.client.send('inventory.components.replace', { id, components: input.components });
  }

  @Get(':id/substitutes')
  listSubstitutes(@Param('id', InventoryIdPipe) id: number) {
    return this.client.send('inventory.substitutes.list', id);
  }

  @Put(':id/substitutes')
  @Roles(Role.ADMIN)
  replaceSubstitutes(@Param('id', InventoryIdPipe) id: number, @Body() input: ReplaceSubstitutesDto) {
    return this.client.send('inventory.substitutes.replace', { id, substituteIds: input.substituteIds });
  }
}

@Module({ controllers: [WarehousesController, MaterialsController] })
export class InventoryModule {}
