import { ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { InventoryGraphController } from './graph/inventory-graph.controller';
import { GRAPH_EVENTS_CLIENT, InventoryGraphPublisher } from './graph/inventory-graph.publisher';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module';
import { StockController } from './stock/stock.controller';
import { StockService } from './stock/stock.service';
import { InventoryController } from './inventory.controller';
import { Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement, Warehouse, WarehouseLink } from './inventory.entity';
import { InventoryService } from './inventory.service';

@Module({
  imports: [TypeOrmModule.forFeature([Warehouse, WarehouseLink, Material, MaterialComponent, MaterialSubstitute, StockBalance, StockMovement]), EventsModule,
    ClientsModule.registerAsync([{
      name: GRAPH_EVENTS_CLIENT, inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        transport: Transport.RMQ,
        options: {
          urls: [config.getOrThrow<string>('RABBITMQ_URL')],
          queue: config.get<string>('GRAPH_RABBITMQ_QUEUE', 'inventory-graph'),
          queueOptions: { durable: true, arguments: { 'x-single-active-consumer': true } },
          persistent: true,
        },
      }),
    }]),
  ],
  controllers: [InventoryController, StockController, InventoryGraphController],
  providers: [InventoryService, StockService, InventoryGraphPublisher],
  exports: [StockService],
})
export class InventoryModule {}
