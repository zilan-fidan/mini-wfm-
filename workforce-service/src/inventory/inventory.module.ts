import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InventoryController } from './inventory.controller';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, Warehouse, WarehouseLink } from './inventory.entity';
import { InventoryService } from './inventory.service';

@Module({
  imports: [TypeOrmModule.forFeature([Warehouse, WarehouseLink, Material, MaterialComponent, MaterialSubstitute, StockBalance])],
  controllers: [InventoryController],
  providers: [InventoryService],
})
export class InventoryModule {}
