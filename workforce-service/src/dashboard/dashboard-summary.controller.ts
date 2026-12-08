import { Controller } from '@nestjs/common';
import { MessagePattern, Transport } from '@nestjs/microservices';
import { DashboardSummaryService } from './dashboard-summary.service';
import { BUILD_DASHBOARD_SUMMARY } from './dashboard-summary.types';

@Controller()
export class DashboardSummaryController {
  constructor(private readonly dashboard: DashboardSummaryService) {}

  @MessagePattern(BUILD_DASHBOARD_SUMMARY, Transport.TCP)
  buildSummary() {
    return this.dashboard.buildSummary(new Date());
  }
}
