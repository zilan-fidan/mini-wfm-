import { Module } from '@nestjs/common';
import { AddressSearchController } from './address-search.controller';
import { WorkOrdersController } from './work-orders.controller';

import { WorkOrderCommentsController } from './work-order-comments.controller';

@Module({
  controllers: [WorkOrdersController, AddressSearchController, WorkOrderCommentsController],
})
export class WorkOrdersModule {}