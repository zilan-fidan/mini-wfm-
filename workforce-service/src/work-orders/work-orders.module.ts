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
      WorkOrderComment,
      WorkOrderAttachment,
      WorkOrderStatusHistory,
      Team,
      WorkforceUser,
    ]),
    CorrelationModule,
    EventsModule,
  ],
  controllers: [WorkOrdersController, TeamSuggestionsController, WorkOrderCommentsController, WorkOrderAttachmentsController],
  providers: [WorkOrdersService, TeamSuggestionsService, OverdueWorkOrdersService, OverdueCheckJob, WorkOrderCommentsService, WorkOrderAttachmentsService],
  exports: [WorkOrdersService],
})
export class WorkOrdersModule {}
