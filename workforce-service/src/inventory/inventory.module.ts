import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { InventoryController } from './inventory.controller';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement, Warehouse, WarehouseLink } from './inventory.entity';
import { InventoryService } from './inventory.service';

@Module({
  imports: [TypeOrmModule.forFeature([Warehouse, WarehouseLink, Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement]), EventsModule],
  controllers: [InventoryController, StockController],
  providers: [InventoryService, StockService],
  exports: [StockService],
})
export class InventoryModule {}
