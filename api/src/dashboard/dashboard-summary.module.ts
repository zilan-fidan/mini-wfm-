import { Module } from '@nestjs/common';
import { RedisModule } from '../common/redis/redis.module';
import { DashboardSummaryController } from './dashboard-summary.controller';
import { DashboardSummaryService } from './dashboard-summary.service';

@Module({
  imports: [RedisModule],
  controllers: [DashboardSummaryController],
  providers: [DashboardSummaryService],
})
export class DashboardSummaryModule {}
