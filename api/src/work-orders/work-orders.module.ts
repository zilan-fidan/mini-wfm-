import { Module } from '@nestjs/common';
import { AddressSearchController } from './address-search.controller';
import { WorkOrdersController } from './work-orders.controller';

@Module({
  controllers: [WorkOrdersController, AddressSearchController],
})
export class WorkOrdersModule {}