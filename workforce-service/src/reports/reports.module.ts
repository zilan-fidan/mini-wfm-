import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TeamMembership } from '../workforce-users/entities/team-membership.entity';
import { ReportsController } from './reports.controller';
import { TeamSummaryService } from './team-summary.service';

@Module({
  imports: [TypeOrmModule.forFeature([TeamMembership])],
  controllers: [ReportsController],
  providers: [TeamSummaryService],
})
export class ReportsModule {}
