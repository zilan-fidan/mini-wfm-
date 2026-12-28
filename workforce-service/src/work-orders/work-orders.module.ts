import { WorkOrderLocationHistory } from './entities/work-order-location-history.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorkOrder } from './entities/work-order.entity';
import { WorkOrdersService } from './work-orders.service';
import { WorkOrdersController } from './work-orders.controller';
import { TeamSuggestionsController } from './team-suggestions.controller';
import { TeamSuggestionsService } from './team-suggestions.service';
import { Team } from '../teams/entities/team.entity';
import { CorrelationModule } from '../common/correlation/correlation.module';
import { WorkOrderStatusHistory } from './entities/work-order-status-history.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { InventoryModule } from '../inventory/inventory.module';
import { WorkOrderMaterial } from './materials/work-order-material.entity';
import { WorkOrderMaterialsController } from './materials/work-order-materials.controller';
import { WorkOrderMaterialsService } from './materials/work-order-materials.service';
import { EventsModule } from '../events/events.module';
import { OverdueWorkOrdersService } from './overdue/overdue-work-orders.service';
import { OverdueCheckJob } from './overdue/overdue-check.job';

import { WorkOrderComment } from './entities/work-order-comment.entity';
import { WorkOrderCommentsController } from './work-order-comments.controller';
import { WorkOrderCommentsService } from './work-order-comments.service';

import { WorkOrderAttachment } from './entities/work-order-attachment.entity';
import { WorkOrderAttachmentsController } from './work-order-attachments.controller';
import { WorkOrderAttachmentsService } from './work-order-attachments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WorkOrder,
      WorkOrderMaterial,
      WorkOrderComment,
      WorkOrderAttachment,
      WorkOrderStatusHistory,
      WorkOrderLocationHistory,
      Team,
      WorkforceUser,
    ]),
    CorrelationModule,
    EventsModule,
    InventoryModule,
  ],
  controllers: [WorkOrdersController, TeamSuggestionsController, WorkOrderCommentsController, WorkOrderAttachmentsController, WorkOrderMaterialsController],
  providers: [WorkOrdersService, TeamSuggestionsService, OverdueWorkOrdersService, OverdueCheckJob, WorkOrderCommentsService, WorkOrderAttachmentsService, WorkOrderMaterialsService],
  exports: [WorkOrdersService],
})
export class WorkOrdersModule {}
