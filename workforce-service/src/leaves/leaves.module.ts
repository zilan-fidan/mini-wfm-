import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventsModule } from '../events/events.module';
import { ExpirePendingLeavesJob } from './expire-pending-leaves.job';
import { LeaveRequest } from './leave-request.entity';
import { LeavesController } from './leaves.controller';
import { LeavesService } from './leaves.service';

@Module({
  imports: [TypeOrmModule.forFeature([LeaveRequest]), EventsModule],
  controllers: [LeavesController],
  providers: [LeavesService, ExpirePendingLeavesJob],
})
export class LeavesModule {}
