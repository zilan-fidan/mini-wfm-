import { Body, Controller, Get, HttpCode, Inject, Module, Param, Post, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';
import { InventoryIdPipe } from '../inventory/inventory-id.pipe';
import { MovementsQuery, TransferDto, WarehouseMovementDto, WarehouseStockQuery } from './stock.dto';

@ApiTags('stock')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller()
class StockController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Post('stock/in')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.PLANNER)
  stockIn(@Body() input: WarehouseMovementDto) {
    return this.client.send('stock.in', input);
  }

  @Post('stock/out')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.PLANNER)
  stockOut(@Body() input: WarehouseMovementDto) {
    return this.client.send('stock.out', input);
  }

  @Post('stock/transfer')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.PLANNER)
  transfer(@Body() input: TransferDto) {
    return this.client.send('stock.transfer', input);
  }

  @Get('warehouses/:id/stock')
  list(@Param('id', InventoryIdPipe) warehouseId: number, @Query() { hideZero, ...filters }: WarehouseStockQuery) {
    return this.client.send('stock.list', { warehouseId, ...filters, hideZero: hideZero === 'true' });
  }

  @Get('stock/movements')
  movements(@Query() filters: MovementsQuery) {
    return this.client.send('stock.movements', filters);
  }
}

@Module({ controllers: [StockController] })
export class StockModule {}
