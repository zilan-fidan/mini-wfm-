import { WorkOrderMaterialsController } from './work-order-materials.controller';
import { Module } from '@nestjs/common';
import { AddressSearchController } from './address-search.controller';
import { WorkOrdersController } from './work-orders.controller';

import { WorkOrderCommentsController } from './work-order-comments.controller';

import { WorkOrderAttachmentsController } from './attachments/work-order-attachments.controller';

@Module({
  controllers: [WorkOrdersController, AddressSearchController, WorkOrderCommentsController, WorkOrderAttachmentsController, WorkOrderMaterialsController],
})
export class WorkOrdersModule {}